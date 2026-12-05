process.env.JWT_SECRET = process.env.JWT_SECRET || "phase14-engineering-guarantees-secret-2026";
process.env.BOOKING_RATE_LIMIT_MAX = "200";
process.env.BOOKING_RATE_LIMIT_WINDOW_MS = "10000";

const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const crypto = require("node:crypto");
const { MongoMemoryServer } = require("mongodb-memory-server");

const { connectDB, disconnectDB } = require("../config/db");
const { createApp } = require("../app");
const { seedDatabase } = require("../services/seedService");
const holdExpiryService = require("../services/holdExpiryService");
const bookingService = require("../services/bookingService");
const { setGoogleTokenVerifierForTests } = require("../services/googleAuthService");

const User = require("../models/User");
const DropEvent = require("../models/DropEvent");
const InventoryUnit = require("../models/InventoryUnit");
const Booking = require("../models/Booking");
const QueueTicket = require("../models/QueueTicket");
const TelemetryLog = require("../models/TelemetryLog");
const Movie = require("../models/Movie");
const Cinema = require("../models/Cinema");
const MovieShow = require("../models/MovieShow");
const MovieSeat = require("../models/MovieSeat");
const MovieBooking = require("../models/MovieBooking");

async function api(baseUrl, path, { method = "GET", token = null, body = null, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

describe("Phase 14 — Audit Bug Fixes & Five Engineering Guarantees Verification", () => {
  let mongod;
  let mongoUri;
  let httpServer;
  let baseUrl;

  before(async () => {
    mongod = await MongoMemoryServer.create();
    mongoUri = mongod.getUri();
    await connectDB(mongoUri);
    await Promise.all([
      User.syncIndexes(),
      DropEvent.syncIndexes(),
      InventoryUnit.syncIndexes(),
      Booking.syncIndexes(),
      QueueTicket.syncIndexes(),
      TelemetryLog.syncIndexes(),
      Movie.syncIndexes(),
      Cinema.syncIndexes(),
      MovieShow.syncIndexes(),
      MovieSeat.syncIndexes(),
      MovieBooking.syncIndexes()
    ]);

    const app = createApp();
    httpServer = http.createServer(app);
    await new Promise((resolve) => httpServer.listen(0, resolve));
    baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
    app.set("labBaseUrl", baseUrl);
  });

  beforeEach(async () => {
    process.env.HOLD_DURATION_SECONDS = "120";
    process.env.BOOKING_RATE_LIMIT_MAX = "200";
    process.env.BOOKING_RATE_LIMIT_WINDOW_MS = "10000";
    setGoogleTokenVerifierForTests(null);
    await Promise.all([
      User.deleteMany({}),
      DropEvent.deleteMany({}),
      InventoryUnit.deleteMany({}),
      Booking.deleteMany({}),
      QueueTicket.deleteMany({}),
      TelemetryLog.deleteMany({}),
      Movie.deleteMany({}),
      Cinema.deleteMany({}),
      MovieShow.deleteMany({}),
      MovieSeat.deleteMany({}),
      MovieBooking.deleteMany({})
    ]);
    await seedDatabase();
  });

  after(async () => {
    holdExpiryService.stopHoldSweeper();
    setGoogleTokenVerifierForTests(null);
    if (httpServer) {
      httpServer.closeAllConnections?.();
      await new Promise((resolve) => httpServer.close(resolve));
    }
    try {
      await disconnectDB();
    } finally {
      if (mongod) await mongod.stop();
    }
  });

  async function createTestUsers(count = 20, prefix = "contender") {
    const tokens = [];
    for (let i = 0; i < count; i += 1) {
      const res = await api(baseUrl, "/api/auth/register", {
        method: "POST",
        body: {
          name: `${prefix} ${i + 1}`,
          email: `${prefix}-${i + 1}-${crypto.randomBytes(2).toString("hex")}@example.com`,
          password: "Password123!"
        }
      });
      assert.equal(res.status, 201);
      tokens.push({ token: res.data.token, user: res.data.user });
    }
    return tokens;
  }

  it("1. Concurrent Request Safety: 10 available seats vs 100 simultaneous booking requests (Railway & Movies) and repeated single-seat contention", async () => {
    const users = await createTestUsers(20, "raceuser");

    // A. Railway / Drop: 10 available units vs 100 simultaneous hold requests across 20 contenders
    const amanRes = await api(baseUrl, "/api/auth/demo", {
      method: "POST",
      body: { persona: "Aman" }
    });
    const slug = "12951-mumbai-delhi-rajdhani";
    const drop = await DropEvent.findOne({ slug }).lean();
    const targetUnits = await InventoryUnit.find({
      dropId: drop._id,
      status: "AVAILABLE",
      isLabDisposable: { $ne: true }
    })
      .sort({ unitCode: 1 })
      .limit(10)
      .lean();
    assert.equal(targetUnits.length, 10);

    const railHoldResponses = await Promise.all(
      Array.from({ length: 100 }, (_, idx) => {
        const actor = users[idx % users.length];
        const unit = targetUnits[idx % targetUnits.length];
        return api(baseUrl, "/api/bookings/hold", {
          method: "POST",
          token: actor.token,
          body: {
            dropSlug: slug,
            unitIds: [String(unit._id)],
            passengers: [{ name: `Race Pax ${idx + 1}`, age: 25, preference: "LB" }]
          }
        }).then((r) => ({ ...r, actor, unitId: String(unit._id) }));
      })
    );

    const railWins = railHoldResponses.filter((r) => r.status === 201);
    const railConflicts = railHoldResponses.filter((r) => r.status === 409);
    assert.ok(railWins.length >= 1 && railWins.length <= 10, `Expected <= 10 wins, got ${railWins.length}`);
    assert.equal(railWins.length, 10, "All 10 distinct units should be won cleanly once each");
    assert.equal(railConflicts.length, 90);

    const wonUnitIds = railWins.map((w) => w.unitId);
    assert.equal(new Set(wonUnitIds).size, 10, "Zero duplicate unit allocations allowed");

    // Confirm all 10 holds and verify exact DB inventory conservation
    await Promise.all(
      railWins.map((w, i) =>
        api(baseUrl, "/api/bookings/confirm", {
          method: "POST",
          token: w.actor.token,
          headers: { "Idempotency-Key": `rail-race-confirm-${i}` },
          body: { holdToken: w.data.holdToken, paymentMethod: "UPI" }
        })
      )
    );

    const postRailUnits = await InventoryUnit.find({ _id: { $in: targetUnits.map((u) => u._id) } }).lean();
    const bookedCount = postRailUnits.filter((u) => u.status === "BOOKED").length;
    const availAfter = postRailUnits.filter((u) => u.status === "AVAILABLE").length;
    assert.equal(bookedCount, 10);
    assert.equal(availAfter, 0);
    assert.equal(await Booking.countDocuments({ dropId: drop._id }), 10);

    // B. Movies: 10 available seats vs 100 simultaneous hold requests on one showtime
    const show = await MovieShow.findOne({}).sort({ dateIso: 1 }).lean();
    const targetMovieSeats = await MovieSeat.find({
      showId: show._id,
      status: "AVAILABLE",
      isLabDisposable: { $ne: true }
    })
      .sort({ seatCode: 1 })
      .limit(10)
      .lean();
    assert.equal(targetMovieSeats.length, 10);

    const initialShowAvail = await MovieSeat.countDocuments({
      showId: show._id,
      status: "AVAILABLE",
      isLabDisposable: { $ne: true }
    });

    const movieHoldResponses = await Promise.all(
      Array.from({ length: 100 }, (_, idx) => {
        const actor = users[idx % users.length];
        const seat = targetMovieSeats[idx % targetMovieSeats.length];
        return api(baseUrl, `/api/movies/shows/${String(show._id)}/hold`, {
          method: "POST",
          token: actor.token,
          body: { seatIds: [String(seat._id)] }
        }).then((r) => ({ ...r, actor, seatId: String(seat._id) }));
      })
    );

    const movieWins = movieHoldResponses.filter((r) => r.status === 201);
    const movieConflicts = movieHoldResponses.filter((r) => r.status === 409);
    assert.equal(movieWins.length, 10, "Exactly 10 seats held from 100 concurrent contenders");
    assert.equal(movieConflicts.length, 90);
    assert.equal(new Set(movieWins.map((w) => w.seatId)).size, 10);

    await Promise.all(
      movieWins.map((w, i) =>
        api(baseUrl, "/api/movies/confirm", {
          method: "POST",
          token: w.actor.token,
          headers: { "Idempotency-Key": `mv-race-confirm-${i}` },
          body: { holdToken: w.data.holdToken, paymentMethod: "CARD" }
        })
      )
    );

    const postShowAvail = await MovieSeat.countDocuments({
      showId: show._id,
      status: "AVAILABLE",
      isLabDisposable: { $ne: true }
    });
    assert.equal(postShowAvail, initialShowAvail - 10, "Remaining seat inventory must match 10 reservations");
    assert.equal(await MovieBooking.countDocuments({ showId: show._id }), 10);

    // C. Repeated Single-Seat Contention + Multi-Seat Lab Storm (10 seats vs 100 requests)
    const disp10 = await api(baseUrl, "/api/lab/disposable-unit", {
      method: "POST",
      token: amanRes.data.token,
      body: { dropSlug: slug, seatCount: 10 }
    });
    assert.equal(disp10.status, 201);
    assert.equal(disp10.data.seatCount, 10);
    assert.equal(disp10.data.unitIds.length, 10);

    const storm10 = await api(baseUrl, "/api/lab/storm", {
      method: "POST",
      token: amanRes.data.token,
      body: {
        dropSlug: slug,
        unitIds: disp10.data.unitIds,
        seatCount: 10,
        requestCount: 100,
        concurrency: 30,
        simultaneousUsers: 20,
        scenario: "MULTI_SEAT_FLASH_DROP"
      }
    });
    assert.equal(storm10.status, 200);
    assert.equal(storm10.data.metrics.totalRequests, 100);
    assert.equal(storm10.data.metrics.successCount, 10);
    assert.equal(storm10.data.metrics.conflictCount, 90);
    assert.equal(storm10.data.metrics.duplicateBookingCount, 0);
    assert.ok(storm10.data.metrics.avgLatencyMs > 0);
    assert.ok(storm10.data.metrics.p50Ms <= storm10.data.metrics.p95Ms);
    assert.ok(storm10.data.metrics.p95Ms <= storm10.data.metrics.p99Ms);
    assert.equal(storm10.data.integrity.consistencyVerified, true);
    assert.equal(storm10.data.integrity.duplicateAllocations, 0);

    // D. Repeated single-seat 50-way race (2 rounds)
    const singleSeat = await MovieSeat.findOne({ showId: show._id, status: "AVAILABLE", isLabDisposable: { $ne: true } }).lean();
    for (let round = 1; round <= 2; round += 1) {
      const fifty = await Promise.all(
        Array.from({ length: 50 }, (_, idx) =>
          api(baseUrl, `/api/movies/shows/${String(show._id)}/hold`, {
            method: "POST",
            token: users[idx % users.length].token,
            body: { seatIds: [String(singleSeat._id)] }
          })
        )
      );
      const wins = fifty.filter((r) => r.status === 201);
      assert.equal(wins.length, 1, `Round ${round}: exactly 1 winner for single seat`);
      assert.equal(fifty.filter((r) => r.status === 409).length, 49);
      await MovieSeat.updateOne(
        { _id: singleSeat._id },
        { $set: { status: "AVAILABLE", heldBy: null, holdToken: null, holdExpiresAt: null } }
      );
    }
  });

  it("2. Atomic Booking & Multi-Seat Lock Ordering: sorted lock order + partial multi-unit hold expiration guard", async () => {
    const amanRes = await api(baseUrl, "/api/auth/demo", { method: "POST", body: { persona: "Aman" } });
    const priyaRes = await api(baseUrl, "/api/auth/demo", { method: "POST", body: { persona: "Priya" } });
    const slug = "12290-nagpur-csmt-duronto";
    const drop = await DropEvent.findOne({ slug }).lean();
    const [u1, u2] = await InventoryUnit.find({ dropId: drop._id, isLabDisposable: { $ne: true } })
      .sort({ _id: 1 })
      .limit(2)
      .lean();

    // Reverse unitIds order concurrently -> sorted acquisition keeps lock order consistent
    const [r1, r2] = await Promise.all([
      api(baseUrl, "/api/bookings/hold", {
        method: "POST",
        token: amanRes.data.token,
        body: {
          dropSlug: slug,
          unitIds: [String(u1._id), String(u2._id)],
          passengers: [
            { name: "Aman One", age: 25, preference: "NA" },
            { name: "Aman Two", age: 26, preference: "NA" }
          ]
        }
      }),
      api(baseUrl, "/api/bookings/hold", {
        method: "POST",
        token: priyaRes.data.token,
        body: {
          dropSlug: slug,
          unitIds: [String(u2._id), String(u1._id)],
          passengers: [
            { name: "Priya One", age: 25, preference: "NA" },
            { name: "Priya Two", age: 26, preference: "NA" }
          ]
        }
      })
    ]);

    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [201, 409]);

    const winner = r1.status === 201 ? r1 : r2;
    const winnerToken = r1.status === 201 ? amanRes.data.token : priyaRes.data.token;

    // Simulate partial reclamation where u1 dropped out of multi-unit hold -> confirm MUST reject 409 cleanly
    await InventoryUnit.updateOne(
      { _id: u1._id },
      { $set: { status: "AVAILABLE", holdToken: null, heldBy: null, holdExpiresAt: null, holdPassengers: [] } }
    );

    const partialConfirm = await api(baseUrl, "/api/bookings/confirm", {
      method: "POST",
      token: winnerToken,
      headers: { "Idempotency-Key": "partial-hold-check-1" },
      body: { holdToken: winner.data.holdToken, paymentMethod: "UPI" }
    });
    assert.equal(partialConfirm.status, 409);
    assert.equal(partialConfirm.data.code, "HOLD_PARTIALLY_EXPIRED");
    assert.equal((await InventoryUnit.findById(u2._id)).status, "AVAILABLE", "Remaining unit released cleanly");
  });

  it("3. Idempotent Checkout: concurrent replays, retry after payment failure, tampering guard, and post-confirm replay rejection", async () => {
    const amanRes = await api(baseUrl, "/api/auth/demo", { method: "POST", body: { persona: "Aman" } });
    const token = amanRes.data.token;
    const slug = "12289-csmt-nagpur-duronto";
    const drop = await DropEvent.findOne({ slug }).lean();
    const unit = await InventoryUnit.findOne({ dropId: drop._id, status: "AVAILABLE", isLabDisposable: { $ne: true } }).lean();

    const holdRes = await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token,
      body: {
        dropSlug: slug,
        unitIds: [String(unit._id)],
        passengers: [{ name: "Idem Test", age: 24, preference: "LB" }]
      }
    });
    assert.equal(holdRes.status, 201);

    // Payment failure returns 402 and does NOT burn idempotency key or confirm ticket
    const failedPay = await api(baseUrl, "/api/bookings/confirm", {
      method: "POST",
      token,
      headers: { "Idempotency-Key": "idem-phase14-retry-1" },
      body: { holdToken: holdRes.data.holdToken, paymentMethod: "UPI", simulateFailure: true }
    });
    assert.equal(failedPay.status, 402);
    assert.equal(await Booking.countDocuments({ userId: amanRes.data.user.id }), 0);

    // Retry same hold with concurrent 10-way burst using exact same Idempotency-Key
    const concurrentConfirms = await Promise.all(
      Array.from({ length: 10 }, () =>
        api(baseUrl, "/api/bookings/confirm", {
          method: "POST",
          token,
          headers: { "Idempotency-Key": "idem-phase14-retry-1" },
          body: { holdToken: holdRes.data.holdToken, paymentMethod: "UPI" }
        })
      )
    );
    const createdOnes = concurrentConfirms.filter((r) => r.status === 201);
    const replayedOnes = concurrentConfirms.filter((r) => r.status === 200);
    assert.equal(createdOnes.length, 1);
    assert.equal(replayedOnes.length, 9);
    const allPnrs = new Set(concurrentConfirms.map((r) => r.data.pnr));
    assert.equal(allPnrs.size, 1);
    assert.equal(await Booking.countDocuments({ userId: amanRes.data.user.id }), 1);

    // Mismatched payload with same Idempotency-Key -> 409 conflict
    const tamperedReplay = await api(baseUrl, "/api/bookings/confirm", {
      method: "POST",
      token,
      headers: { "Idempotency-Key": "idem-phase14-retry-1" },
      body: { holdToken: holdRes.data.holdToken, paymentMethod: "CARD" }
    });
    assert.equal(tamperedReplay.status, 409);
    assert.equal(tamperedReplay.data.code, "IDEMPOTENCY_KEY_CONFLICT");

    // Repeated attempt with a DIFFERENT Idempotency-Key after hold already confirmed -> rejected cleanly (404), 0 duplicate bookings
    const secondAttemptNewKey = await api(baseUrl, "/api/bookings/confirm", {
      method: "POST",
      token,
      headers: { "Idempotency-Key": "idem-phase14-new-key-after-confirm" },
      body: { holdToken: holdRes.data.holdToken, paymentMethod: "UPI" }
    });
    assert.equal(secondAttemptNewKey.status, 404);
    assert.equal(await Booking.countDocuments({ userId: amanRes.data.user.id }), 1);
  });

  it("4. Hold Expiry, Mixed Sweep Bug Fix, Concurrent Expiry-vs-Confirm Race, and Server Restart Recovery", async () => {
    const amanRes = await api(baseUrl, "/api/auth/demo", { method: "POST", body: { persona: "Aman" } });
    const priyaRes = await api(baseUrl, "/api/auth/demo", { method: "POST", body: { persona: "Priya" } });
    const slug = "12002-delhi-bhopal-shatabdi";
    const drop = await DropEvent.findOne({ slug }).lean();
    const unit = await InventoryUnit.findOne({ dropId: drop._id, status: "AVAILABLE", isLabDisposable: { $ne: true } }).lean();
    const show = await MovieShow.findOne({}).lean();
    const mSeat = await MovieSeat.findOne({ showId: show._id, status: "AVAILABLE", isLabDisposable: { $ne: true } }).lean();

    // Expire both 1 railway unit hold and 1 movie seat hold -> sweep must count BOTH cleanly
    await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token: amanRes.data.token,
      body: {
        dropSlug: slug,
        unitIds: [String(unit._id)],
        passengers: [{ name: "Expire Rail", age: 22, preference: "NA" }]
      }
    });
    await api(baseUrl, `/api/movies/shows/${String(show._id)}/hold`, {
      method: "POST",
      token: priyaRes.data.token,
      body: { seatIds: [String(mSeat._id)] }
    });

    const past = new Date(Date.now() - 5000);
    await InventoryUnit.updateOne({ _id: unit._id }, { $set: { holdExpiresAt: past } });
    await MovieSeat.updateOne({ _id: mSeat._id }, { $set: { holdExpiresAt: past } });

    const sweep = await holdExpiryService.sweepExpiredHolds({ allowPromotion: false });
    assert.equal(sweep.releasedCount, 2, "Mixed sweep must count both railway unit and movie seat releases");
    assert.deepEqual(sweep.releasedUnitCodes, [unit.unitCode]);
    assert.deepEqual(sweep.releasedMovieSeatCodes, [mSeat.seatCode]);
    assert.equal((await InventoryUnit.findById(unit._id)).status, "AVAILABLE");
    assert.equal((await MovieSeat.findById(mSeat._id)).status, "AVAILABLE");

    // Simulated application restart while an un-swept expired hold sits in MongoDB
    await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token: amanRes.data.token,
      body: {
        dropSlug: slug,
        unitIds: [String(unit._id)],
        passengers: [{ name: "Restart Recovery", age: 23, preference: "NA" }]
      }
    });
    await InventoryUnit.updateOne({ _id: unit._id }, { $set: { holdExpiresAt: new Date(Date.now() - 2000) } });

    await disconnectDB();
    await connectDB(mongoUri);
    const postRestartSweep = await holdExpiryService.sweepExpiredHolds({ allowPromotion: false });
    assert.equal(postRestartSweep.releasedCount, 1);
    assert.equal((await InventoryUnit.findById(unit._id)).status, "AVAILABLE");

    // Concurrent expiry sweep vs checkout confirm race -> invariant: never AVAILABLE + confirmed booking simultaneously
    const raceHold = await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token: amanRes.data.token,
      body: {
        dropSlug: slug,
        unitIds: [String(unit._id)],
        passengers: [{ name: "Race Expiry", age: 22, preference: "NA" }]
      }
    });
    await InventoryUnit.updateOne({ _id: unit._id }, { $set: { holdExpiresAt: new Date(Date.now() - 10) } });

    const [sweepOutcome, confirmOutcome] = await Promise.all([
      holdExpiryService.sweepExpiredHolds({ allowPromotion: false }),
      bookingService
        .confirmBooking({
          holdToken: raceHold.data.holdToken,
          paymentMethod: "UPI",
          idempotencyKey: "race-exp-confirm-1",
          user: amanRes.data.user
        })
        .catch((err) => ({ rejectedStatus: err.statusCode, code: err.code }))
    ]);

    const finalUnit = await InventoryUnit.findById(unit._id).lean();
    const confirmCount = await Booking.countDocuments({ unitIds: unit._id });
    assert.equal(confirmCount, 0, "Expired hold must never confirm");
    assert.equal(finalUnit.status, "AVAILABLE", "Expired hold must end AVAILABLE");
    assert.ok(sweepOutcome.releasedCount >= 0);
    assert.equal(confirmOutcome.rejectedStatus, 409);
  });

  it("5. Auth Middleware Fix: preserves Google authProvider, avatarUrl, emailVerified, and hasGoogleLinked across /api/auth/me", async () => {
    setGoogleTokenVerifierForTests(async () => ({
      sub: "google-sub-phase14-persist",
      email: "phase14.google@example.com",
      email_verified: true,
      name: "Meera Google",
      picture: "https://example.com/meera-avatar.jpg",
      aud: process.env.GOOGLE_CLIENT_ID || "phase14-client-id",
      iss: "https://accounts.google.com",
      exp: Math.floor(Date.now() / 1000) + 3600
    }));
    process.env.GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "phase14-client-id";

    const loginRes = await api(baseUrl, "/api/auth/google", {
      method: "POST",
      body: { idToken: "valid-token" }
    });
    assert.equal(loginRes.status, 201);
    assert.equal(loginRes.data.user.authProvider, "GOOGLE");

    const meRes = await api(baseUrl, "/api/auth/me", { token: loginRes.data.token });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.data.user.authProvider, "GOOGLE");
    assert.equal(meRes.data.user.emailVerified, true);
    assert.equal(meRes.data.user.avatarUrl, "https://example.com/meera-avatar.jpg");
    assert.equal(meRes.data.user.hasGoogleLinked, true);
    assert.equal(meRes.data.user.googleId, undefined, "Raw Google subject must never leak via API");
  });
});
