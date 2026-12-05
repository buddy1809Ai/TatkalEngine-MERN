const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const crypto = require("node:crypto");
const { MongoMemoryServer } = require("mongodb-memory-server");

const { connectDB, disconnectDB } = require("../config/db");
const { createApp } = require("../app");
const { initSocketServer } = require("../sockets/socketServer");
const User = require("../models/User");
const Movie = require("../models/Movie");
const Cinema = require("../models/Cinema");
const MovieShow = require("../models/MovieShow");
const MovieSeat = require("../models/MovieSeat");
const MovieBooking = require("../models/MovieBooking");
const { seedDatabase } = require("../services/seedService");
const { sweepExpiredHolds } = require("../services/holdExpiryService");
const { acquireMovieSeatHold } = require("../services/movieBookingService");

async function loginPersona(baseUrl, persona) {
  const res = await fetch(`${baseUrl}/api/auth/demo`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ persona })
  });
  const data = await res.json();
  assert.equal(res.status, 200);
  return { token: data.token, user: data.user };
}

describe("Phase 5/Movie Module — Dynamic Catalog, Atomic Seat Holds, Idempotency, Cancellation & Lab", () => {
  let mongod;
  let server;
  let io;
  let baseUrl;
  let aman;
  let priya;

  before(async () => {
    process.env.JWT_SECRET = "movie-test-secret-key-at-least-24chars";
    process.env.HOLD_DURATION_SECONDS = "120";
    process.env.BOOKING_RATE_LIMIT_MAX = "100";
    delete process.env.TMDB_API_KEY;

    mongod = await MongoMemoryServer.create();
    await connectDB(mongod.getUri());
    await Promise.all([
      User.syncIndexes(),
      Movie.syncIndexes(),
      Cinema.syncIndexes(),
      MovieShow.syncIndexes(),
      MovieSeat.syncIndexes(),
      MovieBooking.syncIndexes()
    ]);
    await seedDatabase();

    const app = createApp();
    server = http.createServer(app);
    io = initSocketServer(server);
    app.set("io", io);
    await new Promise((resolve) => server.listen(0, resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    app.set("labBaseUrl", baseUrl);

    aman = await loginPersona(baseUrl, "aman");
    priya = await loginPersona(baseUrl, "priya");
  });

  after(async () => {
    if (io) {
      io.disconnectSockets?.(true);
      await new Promise((resolve) => io.close(resolve));
    }
    if (server) {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
    try {
      await disconnectDB();
    } finally {
      if (mongod) await mongod.stop();
    }
  });

  it("1–2: loads diverse fallback catalog without TMDB key, filters cleanly, and hydrates distinct movies dynamically", async () => {
    const res = await fetch(`${baseUrl}/api/movies?city=Nagpur`);
    const catalog = await res.json();
    assert.equal(res.status, 200);
    assert.equal(catalog.catalogSource, "LOCAL_FALLBACK");
    assert.equal(catalog.tmdbConfigured, false);
    assert.ok(catalog.movies.length >= 15, "Expected 15+ multilingual fallback movies");

    const kalkiSearch = await fetch(`${baseUrl}/api/movies?search=Kalki`);
    const kalkiData = await kalkiSearch.json();
    assert.equal(kalkiSearch.status, 200);
    assert.ok(kalkiData.movies.some((m) => m.slug === "kalki-2898-ad"));

    const marathiRes = await fetch(`${baseUrl}/api/movies?language=Marathi`);
    const marathiData = await marathiRes.json();
    assert.ok(marathiData.movies.some((m) => m.language === "Marathi"));

    // Select a non-default movie dynamically ("kalki-2898-ad") and verify details & Nagpur showtimes
    const detRes = await fetch(`${baseUrl}/api/movies/kalki-2898-ad?city=Nagpur`);
    const det = await detRes.json();
    assert.equal(detRes.status, 200);
    assert.equal(det.movie.slug, "kalki-2898-ad");
    assert.equal(det.movie.title, "Kalki 2898 AD");
    assert.ok(det.cinemas.length >= 2);
    assert.ok(det.cinemas[0].shows.length >= 1);
  });

  it("3–4: scopes seats per show, prevents cross-show holding, and enforces single winner under concurrency", async () => {
    const pushpaRes = await fetch(`${baseUrl}/api/movies/pushpa-2-the-rule?city=Nagpur`);
    const pushpaDet = await pushpaRes.json();
    const show1 = pushpaDet.cinemas[0].shows[0];
    const show2 = pushpaDet.cinemas[1].shows[0];

    const s1SeatsRes = await fetch(`${baseUrl}/api/movies/shows/${show1.id}/seats`);
    const s1Data = await s1SeatsRes.json();
    assert.equal(s1SeatsRes.status, 200);
    assert.equal(s1Data.movie.slug, "pushpa-2-the-rule");

    const seatF10 = s1Data.seats.find((s) => s.seatCode === "F10" && s.status === "AVAILABLE");
    assert.ok(seatF10, "Seat F10 should be open on show1");

    // Reject cross-show seat ID injection cleanly
    const crossRes = await fetch(`${baseUrl}/api/movies/shows/${show2.id}/hold`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${aman.token}`
      },
      body: JSON.stringify({ seatIds: [seatF10.id] })
    });
    assert.equal(crossRes.status, 400);

    // Fire 10 concurrent hold requests from Aman & Priya competing for seat F10
    const storm = await Promise.all(
      Array.from({ length: 10 }, (_, idx) => {
        const actor = idx % 2 === 0 ? aman : priya;
        return fetch(`${baseUrl}/api/movies/shows/${show1.id}/hold`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${actor.token}`
          },
          body: JSON.stringify({ seatIds: [seatF10.id] })
        }).then(async (r) => ({ status: r.status, body: await r.json() }));
      })
    );

    const winners = storm.filter((r) => r.status === 201);
    const conflicts = storm.filter((r) => r.status === 409);
    assert.equal(winners.length, 1, "Exact 1 concurrent caller must win seat hold");
    assert.equal(conflicts.length, 9, "All other concurrent callers must receive 409 Conflict");

    // Cleanup that temporary win via show2 availability check + Priya's same F10 on show2
    const s2SeatsRes = await fetch(`${baseUrl}/api/movies/shows/${show2.id}/seats`);
    const s2Data = await s2SeatsRes.json();
    const s2F10 = s2Data.seats.find((s) => s.seatCode === "F10");
    assert.equal(s2F10.status, "AVAILABLE", "F10 in a different show must remain independently available");
  });

  it("5–6: enforces authoritative server pricing, payment credential guard, payment failure handling & idempotent confirm", async () => {
    const detRes = await fetch(`${baseUrl}/api/movies/stree-2?city=Nagpur`);
    const det = await detRes.json();
    const show = det.cinemas[0].shows[0];
    const seatRes = await fetch(`${baseUrl}/api/movies/shows/${show.id}/seats`);
    const seatData = await seatRes.json();

    const a1 = seatData.seats.find((s) => s.seatCode === "A1" && s.status === "AVAILABLE");
    const a2 = seatData.seats.find((s) => s.seatCode === "A2" && s.status === "AVAILABLE");
    assert.ok(a1 && a2);

    const holdRes = await fetch(`${baseUrl}/api/movies/shows/${show.id}/hold`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${aman.token}`
      },
      body: JSON.stringify({ seatIds: [a1.id, a2.id] })
    });
    const holdData = await holdRes.json();
    assert.equal(holdRes.status, 201);
    assert.equal(holdData.ticketSubtotalInr, a1.priceInr + a2.priceInr);
    assert.equal(holdData.convenienceFeeInr, 40);
    assert.equal(holdData.totalAmountInr, a1.priceInr + a2.priceInr + 40);

    // Attempt to send forbidden real card fields -> 400 rejected
    const badCredsRes = await fetch(`${baseUrl}/api/movies/confirm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${aman.token}`,
        "Idempotency-Key": `cred-check-${crypto.randomUUID()}`
      },
      body: JSON.stringify({
        holdToken: holdData.holdToken,
        paymentMethod: "CARD",
        cardNumber: "4111111111111111"
      })
    });
    assert.equal(badCredsRes.status, 400);

    // Simulate payment failure -> 402 and hold stays intact for retry
    const failRes = await fetch(`${baseUrl}/api/movies/confirm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${aman.token}`,
        "Idempotency-Key": `fail-check-${crypto.randomUUID()}`
      },
      body: JSON.stringify({
        holdToken: holdData.holdToken,
        paymentMethod: "UPI",
        simulateFailure: true
      })
    });
    assert.equal(failRes.status, 402);

    // Concurrent idempotent confirmation (attempt tampered totalAmountInr -> ignored on server)
    const idemKey = `mv-idem-${crypto.randomUUID()}`;
    const confirmCalls = await Promise.all(
      [1, 2, 3].map(() =>
        fetch(`${baseUrl}/api/movies/confirm`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${aman.token}`,
            "Idempotency-Key": idemKey
          },
          body: JSON.stringify({
            holdToken: holdData.holdToken,
            paymentMethod: "UPI",
            totalAmountInr: 1 // Must be ignored on server
          })
        }).then(async (r) => ({ status: r.status, body: await r.json() }))
      )
    );

    const createdDocs = confirmCalls.filter((c) => c.status === 201);
    const replayDocs = confirmCalls.filter((c) => c.status === 200);
    assert.equal(createdDocs.length, 1);
    assert.equal(replayDocs.length, 2);
    assert.ok(replayDocs.every((r) => r.body.idempotentReplay === true));
    assert.equal(confirmCalls[0].body.booking.movieSlug, "stree-2");
    assert.equal(confirmCalls[0].body.booking.totalAmountInr, holdData.totalAmountInr);

    // Reusing same key with different payload -> 409 IDEMPOTENCY_KEY_CONFLICT
    const conflictIdem = await fetch(`${baseUrl}/api/movies/confirm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${aman.token}`,
        "Idempotency-Key": idemKey
      },
      body: JSON.stringify({
        holdToken: holdData.holdToken,
        paymentMethod: "CARD"
      })
    });
    assert.equal(conflictIdem.status, 409);
  });

  it("7–9: expires stale movie holds cleanly, enforces booking ownership, and restores seats on cancellation", async () => {
    const detRes = await fetch(`${baseUrl}/api/movies/kalki-2898-ad?city=Nagpur`);
    const det = await detRes.json();
    const show = det.cinemas[0].shows[0];
    const seatsRes = await fetch(`${baseUrl}/api/movies/shows/${show.id}/seats`);
    const seatsData = await seatsRes.json();
    const b1 = seatsData.seats.find((s) => s.seatCode === "B1" && s.status === "AVAILABLE");
    const b2 = seatsData.seats.find((s) => s.seatCode === "B2" && s.status === "AVAILABLE");

    // 7. Create a 1s-held seat, expire it cleanly, verify confirmation blocked with 409 and sweeper frees it
    const priyaUser = await User.findById(priya.user.id);
    const shortHold = await acquireMovieSeatHold({
      showId: show.id,
      seatIds: [b1.id],
      user: priyaUser,
      now: new Date(Date.now() - 10_000),
      holdDurationSeconds: 1
    });

    const lateConfirm = await fetch(`${baseUrl}/api/movies/confirm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${priya.token}`,
        "Idempotency-Key": `late-${crypto.randomUUID()}`
      },
      body: JSON.stringify({
        holdToken: shortHold.holdToken,
        paymentMethod: "UPI"
      })
    });
    assert.equal(lateConfirm.status, 409);

    const swept = await sweepExpiredHolds();
    assert.ok(swept.releasedCount >= 0);
    const refreshedB1 = await MovieSeat.findById(b1.id).lean();
    assert.equal(refreshedB1.status, "AVAILABLE");

    // 8–9. Hold B1 + B2 cleanly, confirm booking as Priya, enforce Aman cannot cancel/view, then cancel as Priya
    const holdRes = await fetch(`${baseUrl}/api/movies/shows/${show.id}/hold`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${priya.token}`
      },
      body: JSON.stringify({ seatIds: [b1.id, b2.id] })
    });
    const hold = await holdRes.json();
    assert.equal(holdRes.status, 201);

    const confirmRes = await fetch(`${baseUrl}/api/movies/confirm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${priya.token}`,
        "Idempotency-Key": `priya-book-${crypto.randomUUID()}`
      },
      body: JSON.stringify({
        holdToken: hold.holdToken,
        paymentMethod: "NET_BANKING"
      })
    });
    const confirmed = await confirmRes.json();
    assert.equal(confirmRes.status, 201);
    const bookingId = confirmed.booking.id;

    // Ownership checks
    const amanCancelAttempt = await fetch(`${baseUrl}/api/movies/bookings/${bookingId}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${aman.token}` }
    });
    assert.equal(amanCancelAttempt.status, 403);

    const amanRefAttempt = await fetch(`${baseUrl}/api/movies/bookings/ref/${confirmed.bookingReference}`, {
      headers: { Authorization: `Bearer ${aman.token}` }
    });
    assert.equal(amanRefAttempt.status, 403);

    // Owner cancels cleanly -> seats return to AVAILABLE & paymentStatus REFUNDED
    const cancelRes = await fetch(`${baseUrl}/api/movies/bookings/${bookingId}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${priya.token}` }
    });
    const cancelData = await cancelRes.json();
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelData.booking.bookingStatus, "CANCELLED");
    assert.equal(cancelData.booking.paymentStatus, "REFUNDED");
    assert.deepEqual(cancelData.releasedSeatCodes.sort(), ["B1", "B2"]);

    const restoredB1 = await MovieSeat.findById(b1.id).lean();
    assert.equal(restoredB1.status, "AVAILABLE");

    // Duplicate cancel is safely idempotent
    const dupCancel = await fetch(`${baseUrl}/api/movies/bookings/${bookingId}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${priya.token}` }
    });
    const dupData = await dupCancel.json();
    assert.equal(dupCancel.status, 200);
    assert.equal(dupData.alreadyCancelled, true);
  });

  it("10: executes Movie Seat Concurrency Demo in Engineering Lab safely", async () => {
    const labRes = await fetch(`${baseUrl}/api/lab/movie-concurrency-demo`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${aman.token}`
      },
      body: JSON.stringify({ contenderCount: 8 })
    });
    const labData = await labRes.json();
    assert.equal(labRes.status, 200);
    assert.equal(labData.naiveSimulatedWinners, 8);
    assert.equal(labData.safeSuccessfulHolds, 1);
    assert.equal(labData.safeConflicts, 7);
    assert.equal(labData.safeDuplicateCount, 0);
  });
});
