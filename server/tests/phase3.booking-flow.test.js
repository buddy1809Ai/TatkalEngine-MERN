process.env.JWT_SECRET = process.env.JWT_SECRET || "phase3-isolated-test-secret";

const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const mongoose = require("mongoose");
const { MongoMemoryServer, MongoMemoryReplSet } = require("mongodb-memory-server");
const { io: ioClient } = require("socket.io-client");

const { connectDB, disconnectDB } = require("../config/db");
const { createApp } = require("../app");
const { initSocketServer } = require("../sockets/socketServer");
const { seedDatabase } = require("../services/seedService");
const holdExpiryService = require("../services/holdExpiryService");
const waitlistService = require("../services/waitlistService");
const { supportsMultiDocTransactions, runWithOptionalTransaction } = require("../utils/dbTransaction");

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
  return { status: res.status, headers: res.headers, data };
}

function collectEvents(socket, eventNames) {
  const events = [];
  for (const name of eventNames) {
    socket.on(name, (payload) => {
      events.push({ event: name, payload });
    });
  }
  return events;
}

describe("Phase 3 — Atomic Holds, Idempotent Checkout, Cancellation, Waitlist & Sockets", () => {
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
  });

  beforeEach(async () => {
    process.env.HOLD_DURATION_SECONDS = "120";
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
    holdExpiryService.stopHoldSweeper();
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

  async function loginDemo(persona) {
    const res = await api(baseUrl, "/api/auth/demo", {
      method: "POST",
      body: { persona }
    });
    assert.equal(res.status, 200);
    return res.data;
  }

  async function getSampleUnits(slug, sectionCode = null, count = 2) {
    const drop = await DropEvent.findOne({ slug });
    const filter = { dropId: drop._id };
    if (sectionCode) filter.sectionCode = sectionCode;
    const units = await InventoryUnit.find(filter).sort({ unitCode: 1 }).limit(count);
    return { drop, units };
  }

  it("1–5: acquires atomic hold, rejects conflict/BOOKED, reclaims expired hold, and compensates partial multi-unit failures", async () => {
    const aman = await loginDemo("Aman");
    const priya = await loginDemo("Priya");
    const slug = "12290-nagpur-csmt-duronto";
    const { drop, units } = await getSampleUnits(slug, null, 3);
    const [u1, u2, u3] = units;

    // Duplicate unitIds rejected cleanly
    const dupReq = await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token: aman.token,
      body: {
        dropSlug: slug,
        unitIds: [String(u1._id), String(u1._id)],
        passengers: [
          { name: "Aman One", age: 22, preference: "NA" },
          { name: "Aman Two", age: 23, preference: "NA" }
        ]
      }
    });
    assert.equal(dupReq.status, 400);

    // Test 1: Successful hold computes DB price and returns holdToken
    const holdRes = await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token: aman.token,
      body: {
        dropSlug: slug,
        unitIds: [String(u1._id)],
        passengers: [{ name: "Aman", age: 21, preference: "Aisle" }],
        clientFakePrice: 1 // Must be ignored strictly
      }
    });
    assert.equal(holdRes.status, 201);
    assert.equal(holdRes.data.success, true);
    assert.ok(holdRes.data.holdToken.startsWith("HLD-"));
    assert.equal(holdRes.data.totalAmountInr, u1.priceInr);
    assert.equal(holdRes.data.remainingSeconds, 120);

    // Test 2: Another user cannot hold live held unit (409)
    const priyaConflict = await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token: priya.token,
      body: {
        dropSlug: slug,
        unitIds: [String(u1._id)],
        passengers: [{ name: "Priya", age: 21, preference: "NA" }]
      }
    });
    assert.equal(priyaConflict.status, 409);

    const dbU1AfterConflict = await InventoryUnit.findById(u1._id);
    assert.equal(String(dbU1AfterConflict.heldBy), aman.user.id);

    // Test 3: Expired hold can be reclaimed atomically
    await InventoryUnit.updateOne(
      { _id: u1._id },
      { $set: { holdExpiresAt: new Date(Date.now() - 5000) } }
    );
    const reclaimRes = await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token: priya.token,
      body: {
        dropSlug: slug,
        unitIds: [String(u1._id)],
        passengers: [{ name: "Priya", age: 21, preference: "NA" }]
      }
    });
    assert.equal(reclaimRes.status, 201);
    assert.notEqual(reclaimRes.data.holdToken, holdRes.data.holdToken);
    const dbU1Reclaimed = await InventoryUnit.findById(u1._id);
    assert.equal(String(dbU1Reclaimed.heldBy), priya.user.id);

    // Test 4: BOOKED unit cannot be held
    await InventoryUnit.updateOne(
      { _id: u3._id },
      { $set: { status: "BOOKED", bookedBy: aman.user._id } }
    );
    const bookedHoldAttempt = await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token: priya.token,
      body: {
        dropSlug: slug,
        unitIds: [String(u3._id)],
        passengers: [{ name: "Priya", age: 21, preference: "NA" }]
      }
    });
    assert.equal(bookedHoldAttempt.status, 409);

    // Test 5: Multi-unit partial failure rolls back ONLY newly touched units (u2 stays AVAILABLE; Priya keeps u1!)
    const partialFail = await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token: aman.token,
      body: {
        dropSlug: slug,
        unitIds: [String(u2._id), String(u1._id)], // u2 is AVAILABLE, u1 held by Priya
        passengers: [
          { name: "Aman One", age: 21, preference: "NA" },
          { name: "Aman Two", age: 22, preference: "NA" }
        ]
      }
    });
    assert.equal(partialFail.status, 409);
    const dbU2 = await InventoryUnit.findById(u2._id);
    const dbU1StillPriya = await InventoryUnit.findById(u1._id);
    assert.equal(dbU2.status, "AVAILABLE", "Compensation must roll back u2 to AVAILABLE");
    assert.equal(dbU2.holdToken, null);
    assert.equal(dbU1StillPriya.status, "HELD", "Other user hold on u1 must never be released");
    assert.equal(String(dbU1StillPriya.heldBy), priya.user.id);

    // Concurrent hold race on one AVAILABLE unit (u2) -> exact 1 winner (201) and 7 conflicts (409)
    const contenders = await Promise.all(
      Array.from({ length: 8 }, (_, idx) =>
        api(baseUrl, "/api/auth/register", {
          method: "POST",
          body: { name: `Racer ${idx}`, email: `racer${idx}@test.dev`, password: "Password123" }
        })
      )
    );
    const raceResults = await Promise.all(
      contenders.map((res, idx) =>
        api(baseUrl, "/api/bookings/hold", {
          method: "POST",
          token: res.data.token,
          body: {
            dropSlug: slug,
            unitIds: [String(u2._id)],
            passengers: [{ name: `Racer ${idx}`, age: 21, preference: "NA" }]
          }
        })
      )
    );
    assert.equal(raceResults.filter((r) => r.status === 201).length, 1, "Exact 1 concurrent hold winner expected");
    assert.equal(raceResults.filter((r) => r.status === 409).length, 7, "All 7 losing contenders must get 409");
    assert.ok(drop);
  });

  it("6–7: hold expiry sweeper releases expired units and lazy expiry blocks late checkout", async () => {
    const aman = await loginDemo("Aman");
    const slug = "12289-csmt-nagpur-duronto";
    const { units } = await getSampleUnits(slug, "3A", 2);

    const hold1 = await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token: aman.token,
      body: {
        dropSlug: slug,
        unitIds: [String(units[0]._id)],
        passengers: [{ name: "Aman", age: 22, preference: "LB" }]
      }
    });
    assert.equal(hold1.status, 201);

    // Backdate holdExpiresAt -> sweeper releases cleanly
    await InventoryUnit.updateOne(
      { _id: units[0]._id },
      { $set: { holdExpiresAt: new Date(Date.now() - 2000) } }
    );

    // Test 6: Sweeper
    const sweepRes = await holdExpiryService.sweepExpiredHolds({ io: ioServer, allowPromotion: false });
    assert.equal(sweepRes.releasedCount, 1);
    assert.deepEqual(sweepRes.releasedUnitCodes, [units[0].unitCode]);

    const releasedU0 = await InventoryUnit.findById(units[0]._id);
    assert.equal(releasedU0.status, "AVAILABLE");
    assert.equal(releasedU0.holdToken, null);
    assert.equal(releasedU0.heldBy, null);

    // Test 7: Lazy expiry prevents late confirmation even if sweeper didn't run
    const hold2 = await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token: aman.token,
      body: {
        dropSlug: slug,
        unitIds: [String(units[1]._id)],
        passengers: [{ name: "Aman", age: 22, preference: "UB" }]
      }
    });
    assert.equal(hold2.status, 201);

    await InventoryUnit.updateOne(
      { _id: units[1]._id },
      { $set: { holdExpiresAt: new Date(Date.now() - 1000) } }
    );

    const lateConfirm = await api(baseUrl, "/api/bookings/confirm", {
      method: "POST",
      token: aman.token,
      headers: { "Idempotency-Key": "idem-late-expired-1" },
      body: { holdToken: hold2.data.holdToken, paymentMethod: "UPI" }
    });
    assert.equal(lateConfirm.status, 409);
    assert.equal(lateConfirm.data.code, "HOLD_EXPIRED");
    assert.equal(await Booking.countDocuments({}), 0);
    const lazilyReleasedU1 = await InventoryUnit.findById(units[1]._id);
    assert.equal(lazilyReleasedU1.status, "AVAILABLE");
  });

  it("8–12: validates payment methods, handles payment failure safely, and guarantees idempotent single-PNR checkout under concurrency", async () => {
    const aman = await loginDemo("Aman");
    const priya = await loginDemo("Priya");
    const slug = "12951-mumbai-delhi-rajdhani";
    const { units } = await getSampleUnits(slug, "3A", 2);

    const amanHold = await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token: aman.token,
      body: {
        dropSlug: slug,
        unitIds: [String(units[0]._id)],
        passengers: [{ name: "Aman", age: 22, preference: "LB" }]
      }
    });
    assert.equal(amanHold.status, 201);

    // Test 11: Invalid payment method rejected before confirm
    const badMethod = await api(baseUrl, "/api/bookings/confirm", {
      method: "POST",
      token: aman.token,
      headers: { "Idempotency-Key": "idem-bad-method-1" },
      body: { holdToken: amanHold.data.holdToken, paymentMethod: "CRYPTO" }
    });
    assert.equal(badMethod.status, 400);
    assert.equal(badMethod.data.code, "INVALID_PAYMENT_METHOD");

    // Test 12: Simulated payment failure does not confirm booking
    const payFail = await api(baseUrl, "/api/bookings/confirm", {
      method: "POST",
      token: aman.token,
      headers: { "Idempotency-Key": "idem-fail-1" },
      body: {
        holdToken: amanHold.data.holdToken,
        paymentMethod: "CARD",
        simulateFailure: true
      }
    });
    assert.equal(payFail.status, 402);
    assert.equal(payFail.data.code, "PAYMENT_FAILED");
    assert.equal(await Booking.countDocuments({}), 0);
    const stillHeld = await InventoryUnit.findById(units[0]._id);
    assert.equal(stillHeld.status, "HELD");

    // Test 8 & 10: Concurrent confirmations with same Idempotency-Key -> zero duplicate PNR
    const sharedKey = "idem-concurrent-key-99";
    const confirmResults = await Promise.all(
      Array.from({ length: 5 }, () =>
        api(baseUrl, "/api/bookings/confirm", {
          method: "POST",
          token: aman.token,
          headers: { "Idempotency-Key": sharedKey },
          body: { holdToken: amanHold.data.holdToken, paymentMethod: "UPI" }
        })
      )
    );

    const okStatuses = confirmResults.filter((r) => r.status === 200 || r.status === 201);
    assert.equal(okStatuses.length, 5, "All concurrent retries with same key must resolve with same booking");
    const uniquePnrs = [...new Set(okStatuses.map((r) => r.data.pnr))];
    assert.equal(uniquePnrs.length, 1);
    assert.ok(uniquePnrs[0].startsWith("TE-"));
    assert.equal(await Booking.countDocuments({ userId: aman.user.id }), 1);

    // Test 9: Duplicate sequential Idempotency-Key returns same booking; different payload fails 409; Priya using SAME key succeeds
    const seqReplay = await api(baseUrl, "/api/bookings/confirm", {
      method: "POST",
      token: aman.token,
      headers: { "Idempotency-Key": sharedKey },
      body: { holdToken: amanHold.data.holdToken, paymentMethod: "UPI" }
    });
    assert.equal(seqReplay.status, 200);
    assert.equal(seqReplay.data.idempotentReplay, true);
    assert.equal(seqReplay.data.pnr, uniquePnrs[0]);

    const keyConflict = await api(baseUrl, "/api/bookings/confirm", {
      method: "POST",
      token: aman.token,
      headers: { "Idempotency-Key": sharedKey },
      body: { holdToken: amanHold.data.holdToken, paymentMethod: "CARD" }
    });
    assert.equal(keyConflict.status, 409);

    const priyaHold = await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token: priya.token,
      body: {
        dropSlug: slug,
        unitIds: [String(units[1]._id)],
        passengers: [{ name: "Priya", age: 21, preference: "UB" }]
      }
    });
    const priyaSameKeyHeader = await api(baseUrl, "/api/bookings/confirm", {
      method: "POST",
      token: priya.token,
      headers: { "Idempotency-Key": sharedKey }, // Same header value, different user!
      body: { holdToken: priyaHold.data.holdToken, paymentMethod: "NET_BANKING" }
    });
    assert.equal(priyaSameKeyHeader.status, 201);
    assert.notEqual(priyaSameKeyHeader.data.pnr, uniquePnrs[0]);
  });

  it("13–15: enforces booking privacy/ownership and ensures atomic single-release cancellation", async () => {
    const aman = await loginDemo("Aman");
    const priya = await loginDemo("Priya");
    const slug = "12002-delhi-bhopal-shatabdi";
    const { units } = await getSampleUnits(slug, null, 1);

    const hold = await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token: aman.token,
      body: {
        dropSlug: slug,
        unitIds: [String(units[0]._id)],
        passengers: [{ name: "Aman Private", age: 23, preference: "Aisle" }]
      }
    });
    const confirmed = await api(baseUrl, "/api/bookings/confirm", {
      method: "POST",
      token: aman.token,
      headers: { "Idempotency-Key": "idem-cancel-flow-1" },
      body: { holdToken: hold.data.holdToken, paymentMethod: "UPI" }
    });
    assert.equal(confirmed.status, 201);

    const bookingId = confirmed.data.booking.id;
    const pnr = confirmed.data.pnr;

    // Test 13: Priya cannot see Aman's private booking in /my, cannot cancel it, and PNR public view redacts passenger data
    const priyaMy = await api(baseUrl, "/api/bookings/my", { token: priya.token });
    assert.equal(priyaMy.status, 200);
    assert.equal(priyaMy.data.bookings.length, 0);

    const priyaCancel = await api(baseUrl, `/api/bookings/${bookingId}/cancel`, {
      method: "POST",
      token: priya.token
    });
    assert.equal(priyaCancel.status, 403);

    const publicPnr = await api(baseUrl, `/api/bookings/pnr/${pnr}`, { token: priya.token });
    assert.equal(publicPnr.status, 200);
    assert.equal(publicPnr.data.isOwner, false);
    assert.equal(publicPnr.data.booking.passengers, undefined);
    assert.equal(publicPnr.data.booking.userName, undefined);
    assert.equal(publicPnr.data.booking.paymentRef, undefined);

    const ownerPnr = await api(baseUrl, `/api/bookings/pnr/${pnr.toLowerCase()}`, { token: aman.token });
    assert.equal(ownerPnr.status, 200);
    assert.equal(ownerPnr.data.isOwner, true);
    assert.equal(ownerPnr.data.booking.passengers[0].name, "Aman Private");

    const versionBeforeCancel = (await InventoryUnit.findById(units[0]._id)).version;

    // Test 14 & 15: Concurrent + repeated cancellations release unit at most once
    const [c1, c2] = await Promise.all([
      api(baseUrl, `/api/bookings/${bookingId}/cancel`, { method: "POST", token: aman.token }),
      api(baseUrl, `/api/bookings/${bookingId}/cancel`, { method: "POST", token: aman.token })
    ]);

    const cancelStatuses = [c1.status, c2.status].sort();
    assert.deepEqual(cancelStatuses, [200, 409]);

    const winner = c1.status === 200 ? c1 : c2;
    assert.equal(winner.data.booking.ticketState, "CANCELLED");
    assert.equal(winner.data.booking.paymentStatus, "REFUNDED");
    assert.deepEqual(winner.data.releasedUnitCodes, [units[0].unitCode]);

    const c3 = await api(baseUrl, `/api/bookings/${bookingId}/cancel`, { method: "POST", token: aman.token });
    assert.equal(c3.status, 409);

    const unitAfter = await InventoryUnit.findById(units[0]._id);
    assert.equal(unitAfter.status, "AVAILABLE");
    assert.equal(unitAfter.bookedBy, null);
    assert.equal(unitAfter.bookingId, null);
    assert.equal(unitAfter.version, versionBeforeCancel + 1, "Unit must only be released once");
  });

  it("16–18: assigns deterministic FIFO waitlist positions and prevents concurrent double-promotion", async () => {
    const aman = await loginDemo("Aman");
    const priya = await loginDemo("Priya");
    const slug = "12289-csmt-nagpur-duronto";
    const drop = await DropEvent.findOne({ slug });

    // Hold + confirm all 2A units except 1 (keep 1 BOOKED by Aman so we can cancel it later)
    const sectionUnits = await InventoryUnit.find({ dropId: drop._id, sectionCode: "2A" }).sort({ unitCode: 1 });
    assert.ok(sectionUnits.length >= 2);

    // Reject WL join while 2A still has available seats
    const wlTooEarly = await api(baseUrl, "/api/bookings/waitlist", {
      method: "POST",
      token: priya.token,
      body: {
        dropSlug: slug,
        sectionCode: "2A",
        passengers: [{ name: "Priya Early", age: 21, preference: "LB" }]
      }
    });
    assert.equal(wlTooEarly.status, 409);

    // Book u0 as Aman cleanly via hold + confirm, and mark rest of 2A BOOKED for this exhaustion scenario
    const hAman = await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token: aman.token,
      body: {
        dropSlug: slug,
        unitIds: [String(sectionUnits[0]._id)],
        passengers: [{ name: "Aman Holder", age: 22, preference: "LB" }]
      }
    });
    const bAman = await api(baseUrl, "/api/bookings/confirm", {
      method: "POST",
      token: aman.token,
      headers: { "Idempotency-Key": "idem-wl-setup-1" },
      body: { holdToken: hAman.data.holdToken, paymentMethod: "UPI" }
    });
    assert.equal(bAman.status, 201);

    await InventoryUnit.updateMany(
      { _id: { $in: sectionUnits.slice(1).map((u) => u._id) } },
      { $set: { status: "BOOKED", bookedBy: aman.user._id } }
    );

    // Register 3rd user so 3 waitlist entries exist in exact FIFO order
    const u3 = await api(baseUrl, "/api/auth/register", {
      method: "POST",
      body: { name: "Karan WL", email: "karan.wl@test.dev", password: "Password123" }
    });

    // Test 16: Deterministic FIFO WL positions (1, 2, 3)
    const wl1 = await api(baseUrl, "/api/bookings/waitlist", {
      method: "POST",
      token: priya.token,
      body: {
        dropSlug: slug,
        sectionCode: "2A",
        passengers: [{ name: "Priya WL1", age: 21, preference: "LB" }]
      }
    });
    const wl2 = await api(baseUrl, "/api/bookings/waitlist", {
      method: "POST",
      token: u3.data.token,
      body: {
        dropSlug: slug,
        sectionCode: "2A",
        passengers: [{ name: "Karan WL2", age: 24, preference: "UB" }]
      }
    });
    const wl3 = await api(baseUrl, "/api/bookings/waitlist", {
      method: "POST",
      token: priya.token,
      body: {
        dropSlug: slug,
        sectionCode: "2A",
        passengers: [{ name: "Priya WL3", age: 21, preference: "SL" }]
      }
    });

    assert.equal(wl1.status, 201);
    assert.equal(wl1.data.booking.ticketState, "WL");
    assert.equal(wl1.data.booking.promoSource, "WAITLIST_AUTO");
    assert.equal(wl1.data.waitlistPosition, 1);
    assert.equal(wl2.data.waitlistPosition, 2);
    assert.equal(wl3.data.waitlistPosition, 3);

    // Test 17: Cancelling Aman's booking promotes WL1 (earliest eligible), recompacts WL2->#1 & WL3->#2
    const cancelRes = await api(baseUrl, `/api/bookings/${bAman.data.booking.id}/cancel`, {
      method: "POST",
      token: aman.token
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.data.promotedCount, 1);

    const dbWl1 = await Booking.findById(wl1.data.booking.id);
    const dbWl2 = await Booking.findById(wl2.data.booking.id);
    const dbWl3 = await Booking.findById(wl3.data.booking.id);
    assert.equal(dbWl1.ticketState, "CNF");
    assert.equal(dbWl1.promoSource, "WAITLIST_AUTO");
    assert.equal(dbWl1.waitlistPosition, null);
    assert.deepEqual(dbWl1.unitCodes, [sectionUnits[0].unitCode]);
    assert.equal(dbWl2.ticketState, "WL");
    assert.equal(dbWl2.waitlistPosition, 1);
    assert.equal(dbWl3.waitlistPosition, 2);

    // Test 18: Two concurrent promotion processors racing on 1 newly available unit promote at most ONCE
    await InventoryUnit.updateOne(
      { _id: sectionUnits[1]._id },
      { $set: { status: "AVAILABLE", bookedBy: null, bookingId: null } }
    );

    const [pA, pB] = await Promise.all([
      waitlistService.promoteForReleasedUnits({ drop, sectionCode: "2A", io: ioServer }),
      waitlistService.promoteForReleasedUnits({ drop, sectionCode: "2A", io: ioServer })
    ]);

    const totalPromoted = pA.length + pB.length;
    assert.equal(totalPromoted, 1, "Only one booking must be promoted when one unit opens");
    const dbWl2After = await Booking.findById(wl2.data.booking.id);
    const dbWl3After = await Booking.findById(wl3.data.booking.id);
    assert.equal(dbWl2After.ticketState, "CNF");
    assert.equal(dbWl3After.ticketState, "WL");
    assert.equal(dbWl3After.waitlistPosition, 1);
  });

  it("19–20: emits redacted public Socket inventory events and enforces per-user sliding-window 429 rate limiting", async () => {
    const aman = await loginDemo("Aman");
    const priya = await loginDemo("Priya");
    const slug = "12860-howrah-csmt-gitanjali";
    const { units } = await getSampleUnits(slug, null, 2);

    // Test 19: Socket events contain ONLY safe public fields
    const socket = ioClient(baseUrl, {
      auth: { token: aman.token },
      transports: ["websocket"],
      reconnection: false
    });
    await new Promise((resolve) => socket.once("connect", resolve));

    await new Promise((resolve) => {
      socket.emit("queue:join-room", { dropSlug: slug }, () => resolve());
    });

    const recorded = collectEvents(socket, [
      "inventory-held",
      "inventory-booked",
      "inventory-released",
      "hold-expired",
      "waitlist-promoted"
    ]);

    const drop = await DropEvent.findOne({ slug });

    const hold = await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token: aman.token,
      body: {
        dropSlug: slug,
        unitIds: [String(units[0]._id)],
        passengers: [{ name: "Aman Socket", age: 21, preference: "NA" }]
      }
    });
    const confirm = await api(baseUrl, "/api/bookings/confirm", {
      method: "POST",
      token: aman.token,
      headers: { "Idempotency-Key": "idem-socket-event-1" },
      body: { holdToken: hold.data.holdToken, paymentMethod: "UPI" }
    });
    await api(baseUrl, `/api/bookings/${confirm.data.booking.id}/cancel`, {
      method: "POST",
      token: aman.token
    });

    // Trigger hold-expired event via short expired hold + sweeper
    const expireHold = await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token: priya.token,
      body: {
        dropSlug: slug,
        unitIds: [String(units[1]._id)],
        passengers: [{ name: "Priya Sweep", age: 21, preference: "NA" }]
      }
    });
    assert.equal(expireHold.status, 201);
    await InventoryUnit.updateOne(
      { _id: units[1]._id },
      { $set: { holdExpiresAt: new Date(Date.now() - 2000) } }
    );
    await holdExpiryService.sweepExpiredHolds({ io: ioServer, allowPromotion: false });

    // Trigger waitlist-promoted event by marking section full -> WL join -> freeing 1 unit
    const secCode = units[0].sectionCode;
    await InventoryUnit.updateMany(
      { dropId: drop._id, sectionCode: secCode },
      { $set: { status: "BOOKED", bookedBy: aman.user._id } }
    );
    await api(baseUrl, "/api/bookings/waitlist", {
      method: "POST",
      token: priya.token,
      body: {
        dropSlug: slug,
        sectionCode: secCode,
        passengers: [{ name: "Priya Promoted", age: 21, preference: "NA" }]
      }
    });
    await InventoryUnit.updateOne(
      { _id: units[0]._id },
      { $set: { status: "AVAILABLE", bookedBy: null, bookingId: null } }
    );
    await waitlistService.promoteForReleasedUnits({ drop, sectionCode: secCode, io: ioServer });

    await new Promise((resolve) => setTimeout(resolve, 100));
    socket.disconnect();

    const eventNames = recorded.map((e) => e.event);
    assert.ok(eventNames.includes("inventory-held"));
    assert.ok(eventNames.includes("inventory-booked"));
    assert.ok(eventNames.includes("inventory-released"));
    assert.ok(eventNames.includes("hold-expired"));
    assert.ok(eventNames.includes("waitlist-promoted"));

    for (const item of recorded) {
      const keys = Object.keys(item.payload).sort();
      assert.deepEqual(keys, ["dropSlug", "sectionCode", "status", "timestamp", "unitCode"]);
      assert.equal(item.payload.holdToken, undefined);
      assert.equal(item.payload.userId, undefined);
      assert.equal(item.payload.jwt, undefined);
      assert.equal(item.payload.paymentRef, undefined);
    }

    // Test 20: Rate limiter blocks dedicated user after threshold while Priya remains unblocked
    const rateUserRes = await api(baseUrl, "/api/auth/register", {
      method: "POST",
      body: { name: "Rate Tester", email: "ratelimit@test.dev", password: "Password123" }
    });
    assert.equal(rateUserRes.status, 201);
    const rateToken = rateUserRes.data.token;

    process.env.BOOKING_RATE_LIMIT_MAX = "3";
    process.env.BOOKING_RATE_LIMIT_WINDOW_MS = "10000";

    for (let i = 0; i < 3; i += 1) {
      const r = await api(baseUrl, "/api/bookings/hold", {
        method: "POST",
        token: rateToken,
        body: { dropSlug: slug, unitIds: ["bad-id"], passengers: [] }
      });
      assert.notEqual(r.status, 429);
    }

    const blocked = await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token: rateToken,
      body: { dropSlug: slug, unitIds: [String(units[1]._id)], passengers: [{ name: "A", age: 20 }] }
    });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.data.code, "RATE_LIMIT_EXCEEDED");

    const { units: openDropUnits } = await getSampleUnits("12290-nagpur-csmt-duronto", null, 1);
    const priyaAllowed = await api(baseUrl, "/api/bookings/hold", {
      method: "POST",
      token: priya.token,
      body: {
        dropSlug: "12290-nagpur-csmt-duronto",
        unitIds: [String(openDropUnits[0]._id)],
        passengers: [{ name: "Priya Independent", age: 21, preference: "NA" }]
      }
    });
    assert.equal(priyaAllowed.status, 201);
  });
});

describe("Phase 3 Bonus — Replica Set Transaction Commit & Abort Behavior", () => {
  let replSet;

  before(async () => {
    await disconnectDB();
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: "wiredTiger" }
    });
    await connectDB(replSet.getUri());
    await Promise.all([
      User.syncIndexes(),
      DropEvent.syncIndexes(),
      InventoryUnit.syncIndexes(),
      Booking.syncIndexes()
    ]);
  });

  after(async () => {
    try {
      await disconnectDB();
    } finally {
      if (replSet) await replSet.stop();
    }
  });

  it("detects replica set topology, uses ACID transaction, and rolls back cleanly on abort", async () => {
    const canTx = await supportsMultiDocTransactions();
    assert.equal(canTx, true, "MongoMemoryReplSet should report transaction capability true");

    const drop = await DropEvent.create({
      slug: "replset-tx-check",
      title: "Replica Set Tx Drop",
      category: "EXPRESS_TATKAL"
    });

    await assert.rejects(() =>
      runWithOptionalTransaction(async (session, meta) => {
        assert.equal(meta.usedTransaction, true);
        assert.ok(session);

        await InventoryUnit.create(
          [
            {
              dropId: drop._id,
              unitCode: "TX-1",
              sectionCode: "VIP",
              priceInr: 1000
            }
          ],
          { session }
        );
        throw new Error("FORCE_TX_ABORT");
      })
    );

    // Rolled back cleanly so TX-1 was NOT persisted
    const countAfterAbort = await InventoryUnit.countDocuments({ dropId: drop._id });
    assert.equal(countAfterAbort, 0);

    const txSuccess = await runWithOptionalTransaction(async (session, meta) => {
      assert.equal(meta.usedTransaction, true);
      const [created] = await InventoryUnit.create(
        [
          {
            dropId: drop._id,
            unitCode: "TX-2",
            sectionCode: "VIP",
            priceInr: 1000
          }
        ],
        { session }
      );
      return created;
    });
    assert.equal(txSuccess.usedTransaction, true);
    assert.equal(await InventoryUnit.countDocuments({ dropId: drop._id }), 1);
  });
});
