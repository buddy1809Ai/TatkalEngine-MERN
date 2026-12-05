process.env.JWT_SECRET = process.env.JWT_SECRET || "phase16-focused-platform-secret-2026";
process.env.BOOKING_RATE_LIMIT_MAX = "200";
process.env.BOOKING_RATE_LIMIT_WINDOW_MS = "10000";

const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { MongoMemoryServer } = require("mongodb-memory-server");

const { connectDB, disconnectDB } = require("../config/db");
const { createApp } = require("../app");
const { seedDatabase, cleanupLegacyDemoDrops, LEGACY_NON_RAILWAY_SLUGS } = require("../services/seedService");

const User = require("../models/User");
const DropEvent = require("../models/DropEvent");
const InventoryUnit = require("../models/InventoryUnit");
const Booking = require("../models/Booking");
const Movie = require("../models/Movie");
const Cinema = require("../models/Cinema");
const MovieShow = require("../models/MovieShow");
const MovieSeat = require("../models/MovieSeat");
const MovieBooking = require("../models/MovieBooking");
const TelemetryLog = require("../models/TelemetryLog");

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

describe("Phase 16 — Focused Trains+Movies Product Refinement & Multi-Seat Movie Storm", () => {
  let mongod;
  let httpServer;
  let baseUrl;

  before(async () => {
    mongod = await MongoMemoryServer.create();
    await connectDB(mongod.getUri());
    await Promise.all([
      User.syncIndexes(),
      DropEvent.syncIndexes(),
      InventoryUnit.syncIndexes(),
      Booking.syncIndexes(),
      Movie.syncIndexes(),
      Cinema.syncIndexes(),
      MovieShow.syncIndexes(),
      MovieSeat.syncIndexes(),
      MovieBooking.syncIndexes(),
      TelemetryLog.syncIndexes()
    ]);

    const app = createApp();
    httpServer = http.createServer(app);
    await new Promise((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
    app.set("labBaseUrl", baseUrl);
  });

  beforeEach(async () => {
    await Promise.all([
      User.deleteMany({}),
      DropEvent.deleteMany({}),
      InventoryUnit.deleteMany({}),
      Booking.deleteMany({}),
      Movie.deleteMany({}),
      Cinema.deleteMany({}),
      MovieShow.deleteMany({}),
      MovieSeat.deleteMany({}),
      MovieBooking.deleteMany({}),
      TelemetryLog.deleteMany({})
    ]);
    await seedDatabase();
  });

  after(async () => {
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

  it("1: enforces Railway-only DropEvent catalog with batched sectionSummary and cleans legacy event/campus slugs safely", async () => {
    const dropsRes = await api(baseUrl, "/api/drops");
    assert.equal(dropsRes.status, 200);
    assert.equal(dropsRes.data.drops.length, 6);
    for (const drop of dropsRes.data.drops) {
      assert.equal(drop.category, "EXPRESS_TATKAL");
      assert.equal(LEGACY_NON_RAILWAY_SLUGS.includes(drop.slug), false);
      assert.ok(drop.sectionSummary && typeof drop.sectionSummary === "object", "sectionSummary must be batched");
    }

    for (const badCat of ["LIVE_EVENTS", "CAMPUS_SLOTS"]) {
      const rejected = await api(baseUrl, `/api/drops?category=${badCat}`);
      assert.equal(rejected.status, 400);
      assert.equal(rejected.data.code, "INVALID_CATEGORY");
    }

    // Simulate legacy unbooked demo drop in DB & verify safe cleanup removes it without harming real railway bookings
    await DropEvent.collection.insertOne({
      slug: "coldplay-mumbai-arena-drop",
      title: "Coldplay Mumbai Arena Drop",
      category: "LIVE_EVENTS",
      sections: [],
      totalUnits: 0
    });
    const cleanupRes = await cleanupLegacyDemoDrops();
    assert.equal(cleanupRes.dropsRemoved, 1);
    assert.equal(cleanupRes.removedSlugs[0], "coldplay-mumbai-arena-drop");
    assert.equal(await DropEvent.countDocuments(), 6);
  });

  it("2: serves searchable 20-station illustrative Indian Railway directory across code, name, and city", async () => {
    const allStations = await api(baseUrl, "/api/drops/stations");
    assert.equal(allStations.status, 200);
    assert.equal(allStations.data.count, 20);
    const codes = new Set(allStations.data.stations.map((s) => s.code));
    for (const reqCode of ["NGP", "CSMT", "MMCT", "PUNE", "NDLS", "DLI", "HWH", "MAS", "SBC", "HYB", "BPL", "ET", "JP", "ADI", "LKO", "PNBE", "KOAA", "VSKP", "ST", "BZA"]) {
      assert.ok(codes.has(reqCode), `Missing station code ${reqCode}`);
    }

    const byCode = await api(baseUrl, "/api/drops/stations?q=NGP");
    assert.equal(byCode.data.stations.length, 1);
    assert.equal(byCode.data.stations[0].name, "Nagpur");

    const byCity = await api(baseUrl, "/api/drops/stations?q=Kolkata");
    assert.equal(byCity.data.stations.length, 2);
  });

  it("3: runs 10-seat vs 100-request Movie Booking HTTP storm on /api/lab/movie-storm with zero double bookings and safe reset", async () => {
    const authRes = await api(baseUrl, "/api/auth/demo", { method: "POST", body: { persona: "Aman" } });
    assert.equal(authRes.status, 200);
    const token = authRes.data.token;

    // Book a real customer movie seat first to confirm /api/lab/reset leaves real bookings untouched
    const moviesRes = await api(baseUrl, "/api/movies?category=NOW_SHOWING&city=Nagpur");
    const firstMovie = moviesRes.data.movies[0];
    const detailsRes = await api(baseUrl, `/api/movies/${firstMovie.slug}?city=Nagpur`);
    const realShowId = detailsRes.data.cinemas[0].shows[0].id;
    const seatMapRes = await api(baseUrl, `/api/movies/shows/${realShowId}/seats`);
    const availRealSeat = seatMapRes.data.seats.find((s) => s.status === "AVAILABLE");

    const realHold = await api(baseUrl, `/api/movies/shows/${realShowId}/hold`, {
      method: "POST",
      token,
      body: { seatIds: [availRealSeat.id] }
    });
    const realConfirm = await api(baseUrl, "/api/movies/confirm", {
      method: "POST",
      token,
      headers: { "Idempotency-Key": "phase16-real-movie-booking-1" },
      body: { holdToken: realHold.data.holdToken, paymentMethod: "CARD" }
    });
    assert.equal(realConfirm.status, 201);

    // Execute real 10-seat vs 100-request Movie Storm via Engineering Lab
    const storm = await api(baseUrl, "/api/lab/movie-storm", {
      method: "POST",
      token,
      body: {
        seatCount: 10,
        requestCount: 100,
        concurrency: 40,
        simultaneousUsers: 20
      }
    });
    assert.equal(storm.status, 200);
    assert.equal(storm.data.system, "MOVIE");
    assert.equal(storm.data.seatCount, 10);
    assert.equal(storm.data.metrics.totalRequests, 100);
    assert.equal(storm.data.metrics.successCount, 10);
    assert.equal(storm.data.metrics.conflictCount, 90);
    assert.equal(storm.data.metrics.duplicateBookingCount, 0);
    assert.equal(storm.data.integrity.consistencyVerified, true);
    assert.equal(storm.data.integrity.duplicateAllocations, 0);
    assert.equal(storm.data.integrity.reservedVerifiedInDb, 10);
    assert.equal(storm.data.cleanupReleasedCount, 10);

    // Sandbox Reset cleans disposable lab MovieSeats cleanly while keeping customer MovieBooking intact
    const resetRes = await api(baseUrl, "/api/lab/reset", {
      method: "POST",
      token,
      body: { confirm: true, resetScope: "ALL_DISPOSABLE" }
    });
    assert.equal(resetRes.status, 200);
    assert.equal(resetRes.data.disposableUnitsDeleted, 10);
    assert.equal(await MovieBooking.countDocuments({ bookingReference: realConfirm.data.bookingReference }), 1);
  });

  it("4: verifies simulated payment decline leaves hold intact and allows clean idempotent retry afterward", async () => {
    const authRes = await api(baseUrl, "/api/auth/demo", { method: "POST", body: { persona: "Priya" } });
    const token = authRes.data.token;
    const trainSlug = "12290-nagpur-csmt-duronto";
    const unitsRes = await api(baseUrl, `/api/drops/${trainSlug}/units?limit=5`);
    const openUnit = unitsRes.data.units.find((u) => u.status === "AVAILABLE");

    const holdRes = await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token,
      body: {
        dropSlug: trainSlug,
        unitIds: [openUnit.id],
        passengers: [{ name: "Priya PaymentTest", age: 23, preference: "LB" }]
      }
    });
    assert.equal(holdRes.status, 201);

    // 1. Declined simulated payment -> 402 PAYMENT_FAILED; booking NOT created; unit remains HELD
    const failRes = await api(baseUrl, "/api/bookings/confirm", {
      method: "POST",
      token,
      headers: { "Idempotency-Key": "phase16-retry-key-1" },
      body: { holdToken: holdRes.data.holdToken, paymentMethod: "CARD", simulateFailure: true }
    });
    assert.equal(failRes.status, 402);
    assert.equal(failRes.data.code, "PAYMENT_FAILED");
    assert.equal(await Booking.countDocuments({ userId: authRes.data.user.id }), 0);

    // 2. Retry with same key & simulateFailure: false -> confirms single booking cleanly
    const retryOk = await api(baseUrl, "/api/bookings/confirm", {
      method: "POST",
      token,
      headers: { "Idempotency-Key": "phase16-retry-key-1" },
      body: { holdToken: holdRes.data.holdToken, paymentMethod: "CARD", simulateFailure: false }
    });
    assert.equal(retryOk.status, 201);
    assert.equal(retryOk.data.booking.paymentStatus, "SUCCESS");

    // 3. Replaying same key returns idempotent HTTP 200 without creating a duplicate booking
    const replayRes = await api(baseUrl, "/api/bookings/confirm", {
      method: "POST",
      token,
      headers: { "Idempotency-Key": "phase16-retry-key-1" },
      body: { holdToken: holdRes.data.holdToken, paymentMethod: "CARD", simulateFailure: false }
    });
    assert.equal(replayRes.status, 200);
    assert.equal(replayRes.data.idempotentReplay, true);
    assert.equal(await Booking.countDocuments({ userId: authRes.data.user.id }), 1);
  });
});
