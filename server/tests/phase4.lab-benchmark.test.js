process.env.JWT_SECRET = process.env.JWT_SECRET || "phase4-isolated-test-secret";

const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { MongoMemoryServer } = require("mongodb-memory-server");

const { connectDB, disconnectDB } = require("../config/db");
const { createApp } = require("../app");
const { initSocketServer } = require("../sockets/socketServer");
const { seedDatabase } = require("../services/seedService");
const { calculateBenchmarkMetrics } = require("../utils/benchmarkMetrics");
const { runHttpHoldStorm } = require("../services/concurrencyRunner");
const labService = require("../services/labService");

const User = require("../models/User");
const DropEvent = require("../models/DropEvent");
const InventoryUnit = require("../models/InventoryUnit");
const QueueTicket = require("../models/QueueTicket");
const Booking = require("../models/Booking");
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

describe("Phase 4 — Engineering Proof Lab, Concurrency Storm & Telemetry", () => {
  let mongod;
  let httpServer;
  let ioServer;
  let baseUrl;

  before(async () => {
    mongod = await MongoMemoryServer.create();
    await connectDB(mongod.getUri());
    await Promise.all([
      User.syncIndexes(),
      DropEvent.syncIndexes(),
      InventoryUnit.syncIndexes(),
      QueueTicket.syncIndexes(),
      Booking.syncIndexes(),
      TelemetryLog.syncIndexes()
    ]);

    const app = createApp();
    httpServer = http.createServer(app);
    ioServer = initSocketServer(httpServer);
    app.set("io", ioServer);

    await new Promise((resolve) => httpServer.listen(0, resolve));
    baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
    app.set("labBaseUrl", baseUrl);
  });

  beforeEach(async () => {
    process.env.BOOKING_RATE_LIMIT_MAX = "25";
    process.env.BOOKING_RATE_LIMIT_WINDOW_MS = "10000";

    await Promise.all([
      User.deleteMany({}),
      DropEvent.deleteMany({}),
      InventoryUnit.deleteMany({}),
      QueueTicket.deleteMany({}),
      Booking.deleteMany({}),
      TelemetryLog.deleteMany({})
    ]);
    await seedDatabase();
  });

  after(async () => {
    if (ioServer) {
      ioServer.disconnectSockets?.(true);
      await new Promise((resolve) => ioServer.close(resolve));
    }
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

  async function loginDemo(persona = "Aman") {
    const res = await api(baseUrl, "/api/auth/demo", {
      method: "POST",
      body: { persona }
    });
    assert.equal(res.status, 200);
    return res.data;
  }

  it("1–5: enforces auth and validates request bounds, unknown drops, and drop-unit ownership", async () => {
    // Test 1: All lab endpoints require auth
    const checks = [
      api(baseUrl, "/api/lab/telemetry"),
      api(baseUrl, "/api/lab/disposable-unit", { method: "POST", body: { dropSlug: "12290-nagpur-csmt-duronto" } }),
      api(baseUrl, "/api/lab/naive-vs-safe", { method: "POST", body: { requestCount: 15 } }),
      api(baseUrl, "/api/lab/storm", { method: "POST", body: { dropSlug: "12290-nagpur-csmt-duronto", unitId: "65f1b2c3d4e5f60718293a4b", requestCount: 15 } }),
      api(baseUrl, "/api/lab/reset", { method: "POST", body: { confirm: true, resetScope: "ALL_DISPOSABLE" } })
    ];
    const unauthResults = await Promise.all(checks);
    for (const r of unauthResults) {
      assert.equal(r.status, 401);
    }

    const aman = await loginDemo("Aman");
    const slugA = "12290-nagpur-csmt-duronto";
    const slugB = "12002-delhi-bhopal-shatabdi";
    const disp = await api(baseUrl, "/api/lab/disposable-unit", {
      method: "POST",
      token: aman.token,
      body: { dropSlug: slugA }
    });
    assert.equal(disp.status, 201);

    // Test 2 & 3: Bounds check on requestCount (<10 and >300 rejected; naive bounds checked too)
    const tooSmall = await api(baseUrl, "/api/lab/storm", {
      method: "POST",
      token: aman.token,
      body: { dropSlug: slugA, unitId: disp.data.unitId, requestCount: 9 }
    });
    const tooBig = await api(baseUrl, "/api/lab/storm", {
      method: "POST",
      token: aman.token,
      body: { dropSlug: slugA, unitId: disp.data.unitId, requestCount: 301 }
    });
    const naiveSmall = await api(baseUrl, "/api/lab/naive-vs-safe", {
      method: "POST",
      token: aman.token,
      body: { dropSlug: slugA, requestCount: 4 }
    });
    assert.equal(tooSmall.status, 400);
    assert.equal(tooBig.status, 400);
    assert.equal(naiveSmall.status, 400);

    // Test 4: Unknown drop rejected
    const badDrop = await api(baseUrl, "/api/lab/storm", {
      method: "POST",
      token: aman.token,
      body: { dropSlug: "missing-drop-slug", unitId: disp.data.unitId, requestCount: 20 }
    });
    assert.equal(badDrop.status, 404);

    // Test 5: Unit not belonging to drop rejected
    const mismatchDrop = await api(baseUrl, "/api/lab/storm", {
      method: "POST",
      token: aman.token,
      body: { dropSlug: slugB, unitId: disp.data.unitId, requestCount: 20 }
    });
    assert.equal(mismatchDrop.status, 400);
    assert.equal(mismatchDrop.data.code, "UNIT_DROP_MISMATCH");

    // Ensure disposable lab unit is NOT exposed in customer catalog
    const catalogUnits = await api(baseUrl, `/api/drops/${slugA}/units?limit=100`);
    assert.equal(catalogUnits.status, 200);
    assert.equal(
      catalogUnits.data.units.some((u) => u.unitCode === disp.data.unitCode),
      false,
      "Lab disposable units must stay invisible in customer catalog"
    );
  });

  it("6–8: naive demo exhibits TOCTOU duplicate winners while safe storm uses real engine with 1 winner max", async () => {
    const aman = await loginDemo("Aman");
    const slug = "12290-nagpur-csmt-duronto";

    // Test 6 & 7: Naive vs Safe comparison
    const compareRes = await api(baseUrl, "/api/lab/naive-vs-safe", {
      method: "POST",
      token: aman.token,
      body: { dropSlug: slug, requestCount: 25 }
    });
    assert.equal(compareRes.status, 200);
    assert.equal(compareRes.data.simulationLabel, "EDUCATIONAL_SIMULATION");
    assert.ok(compareRes.data.naiveSimulatedWinners > 1, "Naive simulation must demonstrate multiple duplicate winners");
    assert.equal(
      compareRes.data.naiveDuplicateCount,
      compareRes.data.naiveSimulatedWinners - 1
    );
    assert.equal(compareRes.data.safeSuccessfulHolds, 1);
    assert.equal(compareRes.data.safeConflicts, 24);
    assert.equal(compareRes.data.safeDuplicateBookingCount, 0);
    assert.ok(compareRes.data.executionDurationMs > 0);

    // Test 8: Storm executes real hold endpoint against target unit & increments DB version genuinely
    const disp = await api(baseUrl, "/api/lab/disposable-unit", {
      method: "POST",
      token: aman.token,
      body: { dropSlug: slug }
    });
    const beforeVersion = (await InventoryUnit.findById(disp.data.unitId)).version;

    const storm = await api(baseUrl, "/api/lab/storm", {
      method: "POST",
      token: aman.token,
      body: { dropSlug: slug, unitId: disp.data.unitId, requestCount: 50, concurrency: 25 }
    });
    assert.equal(storm.status, 200);
    assert.equal(storm.data.metrics.totalRequests, 50);
    assert.equal(storm.data.metrics.successCount, 1);
    assert.equal(storm.data.metrics.conflictCount, 49);
    assert.equal(storm.data.metrics.duplicateBookingCount, 0);
    assert.equal(storm.data.cleanupReleasedCount, 1);

    const afterUnit = await InventoryUnit.findById(disp.data.unitId);
    assert.equal(afterUnit.status, "AVAILABLE", "Cleanup must restore disposable unit after storm");
    assert.equal(afterUnit.version, beforeVersion + 2, "Version reflects real hold + real cleanup release");
  });

  it("9–10: lab cleanup never releases another user's hold or any BOOKED inventory", async () => {
    const aman = await loginDemo("Aman");
    const priya = await loginDemo("Priya");
    const slug = "12002-delhi-bhopal-shatabdi";
    const drop = await DropEvent.findOne({ slug });
    const units = await InventoryUnit.find({ dropId: drop._id, isLabDisposable: { $ne: true } })
      .sort({ unitCode: 1 })
      .limit(2);
    const [heldByPriyaUnit, bookedUnit] = units;

    // Priya legitimately holds unit[0]
    const priyaHold = await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token: priya.token,
      body: {
        dropSlug: slug,
        unitIds: [String(heldByPriyaUnit._id)],
        passengers: [{ name: "Priya Owner", age: 21, preference: "NA" }]
      }
    });
    assert.equal(priyaHold.status, 201);

    // Confirm unit[1] into a real BOOKED unit
    const amanHold = await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token: aman.token,
      body: {
        dropSlug: slug,
        unitIds: [String(bookedUnit._id)],
        passengers: [{ name: "Aman Booked", age: 22, preference: "NA" }]
      }
    });
    const amanBooked = await api(baseUrl, "/api/bookings/confirm", {
      method: "POST",
      token: aman.token,
      headers: { "Idempotency-Key": "idem-protect-booked-1" },
      body: { holdToken: amanHold.data.holdToken, paymentMethod: "UPI" }
    });
    assert.equal(amanBooked.status, 201);

    // Test 9: Storm + cleanup targeting Priya's live HELD unit leaves Priya's hold completely untouched
    const stormHeld = await api(baseUrl, "/api/lab/storm", {
      method: "POST",
      token: aman.token,
      body: { dropSlug: slug, unitId: String(heldByPriyaUnit._id), requestCount: 12 }
    });
    assert.equal(stormHeld.status, 200);
    assert.equal(stormHeld.data.metrics.successCount, 0);
    assert.equal(stormHeld.data.metrics.conflictCount, 12);
    assert.equal(stormHeld.data.cleanupReleasedCount, 0);

    const priyaDbUnit = await InventoryUnit.findById(heldByPriyaUnit._id);
    assert.equal(priyaDbUnit.status, "HELD");
    assert.equal(priyaDbUnit.holdToken, priyaHold.data.holdToken);
    assert.equal(String(priyaDbUnit.heldBy), priya.user.id);

    // Test 10: Storm + explicit cleanup attempt on BOOKED unit NEVER releases BOOKED unit
    const stormBooked = await api(baseUrl, "/api/lab/storm", {
      method: "POST",
      token: aman.token,
      body: { dropSlug: slug, unitId: String(bookedUnit._id), requestCount: 12 }
    });
    assert.equal(stormBooked.status, 200);
    assert.equal(stormBooked.data.metrics.successCount, 0);

    const forcedCleanupOnBooked = await labService.releaseLabRunHolds({
      dropId: drop._id,
      unitId: bookedUnit._id,
      winningHolds: [{ holdToken: "HLD-FAKE", userId: aman.user.id }]
    });
    assert.equal(forcedCleanupOnBooked, 0);

    const bookedDbAfter = await InventoryUnit.findById(bookedUnit._id);
    assert.equal(bookedDbAfter.status, "BOOKED");
    assert.equal(String(bookedDbAfter.bookingId), amanBooked.data.booking.id);
  });

  it("11–13: returns sanitized real TelemetryLog entries and protects customer data on /api/lab/reset", async () => {
    const aman = await loginDemo("Aman");
    const slug = "12289-csmt-nagpur-duronto";
    const drop = await DropEvent.findOne({ slug });
    const customerUnit = await InventoryUnit.findOne({ dropId: drop._id, isLabDisposable: { $ne: true } });

    // Create a genuine customer booking first
    const custHold = await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token: aman.token,
      body: {
        dropSlug: slug,
        unitIds: [String(customerUnit._id)],
        passengers: [{ name: "Real Customer", age: 25, preference: "LB" }]
      }
    });
    const custConfirm = await api(baseUrl, "/api/bookings/confirm", {
      method: "POST",
      token: aman.token,
      headers: { "Idempotency-Key": "idem-cust-keep-1" },
      body: { holdToken: custHold.data.holdToken, paymentMethod: "CARD" }
    });
    assert.equal(custConfirm.status, 201);

    // Provision and run a lab storm
    const disp = await api(baseUrl, "/api/lab/disposable-unit", {
      method: "POST",
      token: aman.token,
      body: { dropSlug: slug }
    });
    await api(baseUrl, "/api/lab/storm", {
      method: "POST",
      token: aman.token,
      body: { dropSlug: slug, unitId: disp.data.unitId, requestCount: 15 }
    });

    // Test 11 & 12: Telemetry returns real newest-first records without internal IDs or secrets
    const telRes = await api(baseUrl, `/api/lab/telemetry?limit=10&dropSlug=${slug}&sinceMinutes=5`, {
      token: aman.token
    });
    assert.equal(telRes.status, 200);
    assert.ok(telRes.data.count > 0);
    const actions = telRes.data.logs.map((l) => l.action);
    assert.ok(actions.includes("LAB_STORM_SUMMARY"));

    for (const row of telRes.data.logs) {
      assert.equal(row._id, undefined);
      assert.equal(row.dropId, undefined);
      assert.equal(row.userId, undefined);
      assert.equal(row.email, undefined);
      assert.equal(row.holdToken, undefined);
      assert.ok(row.createdAt);
    }

    // Test 13: Reset validates confirm + rejects targeting real customer unit + never deletes customer Booking
    const missingConfirm = await api(baseUrl, "/api/lab/reset", {
      method: "POST",
      token: aman.token,
      body: { confirm: false, labRunId: disp.data.labRunId }
    });
    assert.equal(missingConfirm.status, 400);

    const targetCustomerUnit = await api(baseUrl, "/api/lab/reset", {
      method: "POST",
      token: aman.token,
      body: { confirm: true, disposableUnitId: String(customerUnit._id) }
    });
    assert.equal(targetCustomerUnit.status, 403);

    const resetOk = await api(baseUrl, "/api/lab/reset", {
      method: "POST",
      token: aman.token,
      body: { confirm: true, labRunId: disp.data.labRunId }
    });
    assert.equal(resetOk.status, 200);
    assert.equal(resetOk.data.disposableUnitsDeleted, 1);
    assert.ok(resetOk.data.labTelemetryDeleted >= 1);

    // Repeat reset is safely idempotent
    const resetRepeat = await api(baseUrl, "/api/lab/reset", {
      method: "POST",
      token: aman.token,
      body: { confirm: true, labRunId: disp.data.labRunId }
    });
    assert.equal(resetRepeat.status, 200);
    assert.equal(resetRepeat.data.disposableUnitsDeleted, 0);

    // Verify zero customer data harmed
    assert.equal(await Booking.countDocuments({ pnr: custConfirm.data.pnr }), 1);
    const preservedCustUnit = await InventoryUnit.findById(customerUnit._id);
    assert.equal(preservedCustUnit.status, "BOOKED");
    assert.equal(await DropEvent.countDocuments(), 6);
  });

  it("14–16: computes exact percentiles, handles empty samples honestly, and counts network/5xx errors accurately", async () => {
    // Test 14: Exact nearest-rank P50/P95/P99 on 1..100ms
    const samples = Array.from({ length: 100 }, (_, i) => ({
      latencyMs: i + 1,
      outcome: i === 0 ? "SUCCESS" : i === 99 ? "ERROR" : "CONFLICT"
    }));
    const m = calculateBenchmarkMetrics(samples, 500);
    assert.equal(m.insufficientSamples, false);
    assert.equal(m.totalRequests, 100);
    assert.equal(m.successCount, 1);
    assert.equal(m.conflictCount, 98);
    assert.equal(m.errorCount, 1);
    assert.equal(m.p50Ms, 50);
    assert.equal(m.p95Ms, 95);
    assert.equal(m.p99Ms, 99);
    assert.equal(m.minLatencyMs, 1);
    assert.equal(m.maxLatencyMs, 100);
    assert.equal(m.requestsPerSecond, 200);

    // Test 15: Empty samples never fabricate 0ms percentiles
    const empty = calculateBenchmarkMetrics([], 0);
    assert.equal(empty.insufficientSamples, true);
    assert.equal(empty.p50Ms, null);
    assert.equal(empty.p95Ms, null);
    assert.equal(empty.p99Ms, null);
    assert.equal(empty.minLatencyMs, null);
    assert.equal(empty.maxLatencyMs, null);
    assert.ok(empty.note);

    // Test 16: Unexpected errors (closed/unreachable port) are counted accurately
    const closedServer = http.createServer();
    await new Promise((resolve) => closedServer.listen(0, "127.0.0.1", resolve));
    const closedPort = closedServer.address().port;
    await new Promise((resolve) => closedServer.close(resolve));

    const aman = await loginDemo("Aman");
    const errRun = await runHttpHoldStorm({
      baseUrl: `http://127.0.0.1:${closedPort}`,
      dropSlug: "12290-nagpur-csmt-duronto",
      unitId: "65f1b2c3d4e5f60718293a4b",
      requestCount: 6,
      concurrency: 3,
      identities: [{ userId: aman.user.id, label: "ErrTest", token: aman.token }]
    });
    assert.equal(errRun.metrics.totalRequests, 6);
    assert.equal(errRun.metrics.successCount, 0);
    assert.equal(errRun.metrics.errorCount, 6);
  });

  it("17: keeps concurrent lab runs completely isolated on separate disposable units and run IDs", async () => {
    const aman = await loginDemo("Aman");
    const slugA = "12290-nagpur-csmt-duronto";
    const slugB = "12860-howrah-csmt-gitanjali";

    const [dispA, dispB] = await Promise.all([
      api(baseUrl, "/api/lab/disposable-unit", {
        method: "POST",
        token: aman.token,
        body: { dropSlug: slugA }
      }),
      api(baseUrl, "/api/lab/disposable-unit", {
        method: "POST",
        token: aman.token,
        body: { dropSlug: slugB }
      })
    ]);

    assert.equal(dispA.status, 201);
    assert.equal(dispB.status, 201);
    assert.notEqual(dispA.data.labRunId, dispB.data.labRunId);

    // Run both storms concurrently (15 requests each; combined 30 spread over 15 contender pool = 2 req/contender < rate limit)
    const [stormA, stormB] = await Promise.all([
      api(baseUrl, "/api/lab/storm", {
        method: "POST",
        token: aman.token,
        body: { dropSlug: slugA, unitId: dispA.data.unitId, requestCount: 15, concurrency: 8 }
      }),
      api(baseUrl, "/api/lab/storm", {
        method: "POST",
        token: aman.token,
        body: { dropSlug: slugB, unitId: dispB.data.unitId, requestCount: 15, concurrency: 8 }
      })
    ]);

    assert.equal(stormA.status, 200);
    assert.equal(stormB.status, 200);
    assert.equal(stormA.data.metrics.successCount, 1);
    assert.equal(stormB.data.metrics.successCount, 1);
    assert.equal(stormA.data.metrics.duplicateBookingCount, 0);
    assert.equal(stormB.data.metrics.duplicateBookingCount, 0);

    // Resetting ONLY Run A must leave Run B's disposable unit & telemetry untouched
    const resetA = await api(baseUrl, "/api/lab/reset", {
      method: "POST",
      token: aman.token,
      body: { confirm: true, labRunId: dispA.data.labRunId }
    });
    assert.equal(resetA.status, 200);

    assert.equal(await InventoryUnit.findById(dispA.data.unitId), null);
    assert.ok(await InventoryUnit.findById(dispB.data.unitId));
    assert.ok((await TelemetryLog.countDocuments({ labRunId: dispB.data.labRunId })) >= 1);
  });
});
