const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const bcrypt = require("bcryptjs");
const { MongoMemoryServer } = require("mongodb-memory-server");

const { connectDB, disconnectDB } = require("../config/db");
const { createApp } = require("../app");
const User = require("../models/User");
const DropEvent = require("../models/DropEvent");
const InventoryUnit = require("../models/InventoryUnit");
const QueueTicket = require("../models/QueueTicket");
const Booking = require("../models/Booking");
const TelemetryLog = require("../models/TelemetryLog");
const { seedDatabase } = require("../services/seedService");

describe("Phase 1 — Foundation, Mongoose Models & Idempotent Seed", () => {
  let mongod;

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
  });

  after(async () => {
    try {
      await disconnectDB();
    } finally {
      if (mongod) {
        await mongod.stop();
      }
    }
  });

  it("initializes MongoDB connection, Express health endpoint, and expected indexes", async () => {
    const app = createApp();
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, resolve));
    const port = server.address().port;

    try {
      const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`);
      const health = await healthRes.json();
      assert.equal(healthRes.status, 200);
      assert.equal(health.app, "TatkalEngine");
      assert.equal(health.status, "ok");
      assert.equal(health.database.connected, true);
      assert.ok(health.timestamp);

      const notFoundRes = await fetch(`http://127.0.0.1:${port}/api/unknown-phase1-route`);
      assert.equal(notFoundRes.status, 404);
    } finally {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }

    const invIndexes = await InventoryUnit.collection.indexes();
    const holdIdx = invIndexes.find((idx) => idx.key && idx.key.holdExpiresAt === 1);
    assert.ok(holdIdx, "holdExpiresAt index should exist on InventoryUnit");
    assert.equal(
      holdIdx.expireAfterSeconds,
      undefined,
      "InventoryUnit must NOT use TTL deletion on holdExpiresAt"
    );

    const telemetryIndexes = await TelemetryLog.collection.indexes();
    const ttlIdx = telemetryIndexes.find((idx) => idx.key && idx.key.createdAt === 1);
    assert.ok(ttlIdx && ttlIdx.expireAfterSeconds === 7 * 24 * 60 * 60, "TelemetryLog must enforce ~7d TTL");
  });

  it("enforces User email lowercase normalization and uniqueness", async () => {
    const hash = await bcrypt.hash("TestPass@123", 10);
    const u1 = await User.create({
      name: "Normalize Check",
      email: "  CaseCheck.User@EXAMPLE.com ",
      passwordHash: hash
    });
    assert.equal(u1.email, "casecheck.user@example.com");

    await assert.rejects(
      () =>
        User.create({
          name: "Duplicate User",
          email: "CASECHECK.USER@example.com",
          passwordHash: hash
        }),
      (err) => err.code === 11000
    );
  });

  it("validates DropEvent category enum (trains-only EXPRESS_TATKAL)", async () => {
    for (const invalidCat of ["FLIGHT_BOOKING", "LIVE_EVENTS", "CAMPUS_SLOTS"]) {
      await assert.rejects(
        () =>
          DropEvent.create({
            slug: `invalid-category-${invalidCat.toLowerCase()}`,
            title: "Disallowed Category",
            category: invalidCat
          }),
        (err) => err.name === "ValidationError"
      );
    }
  });

  it("enforces unique dropId + unitCode on InventoryUnit", async () => {
    const drop = await DropEvent.create({
      slug: "unit-uniqueness-test",
      title: "Unit Uniqueness Test",
      category: "EXPRESS_TATKAL"
    });

    await InventoryUnit.create({
      dropId: drop._id,
      unitCode: "VIP-A1",
      sectionCode: "VIP",
      priceInr: 2000
    });

    await assert.rejects(
      () =>
        InventoryUnit.create({
          dropId: drop._id,
          unitCode: "VIP-A1",
          sectionCode: "VIP",
          priceInr: 2000
        }),
      (err) => err.code === 11000
    );
  });

  it("enforces unique PNR on Booking and active-status partial index on QueueTicket", async () => {
    const drop = await DropEvent.create({
      slug: "booking-pnr-test",
      title: "PNR Test Drop",
      category: "EXPRESS_TATKAL"
    });
    const hash = await bcrypt.hash("Pass@1234", 10);
    const user = await User.create({
      name: "PNR Tester",
      email: "pnr.tester@example.com",
      passwordHash: hash
    });

    await Booking.create({
      pnr: "TE-PNR001",
      dropId: drop._id,
      userId: user._id,
      userName: user.name,
      totalAmountInr: 500
    });

    await assert.rejects(
      () =>
        Booking.create({
          pnr: "TE-PNR001",
          dropId: drop._id,
          userId: user._id,
          userName: user.name,
          totalAmountInr: 500
        }),
      (err) => err.code === 11000
    );

    // Same user can have an EXPIRED ticket and 1 active WAITING ticket, but not two active tickets
    await QueueTicket.create({
      dropId: drop._id,
      userId: user._id,
      userName: user.name,
      tokenNumber: 1,
      status: "EXPIRED"
    });
    await QueueTicket.create({
      dropId: drop._id,
      userId: user._id,
      userName: user.name,
      tokenNumber: 2,
      status: "WAITING"
    });
    await assert.rejects(
      () =>
        QueueTicket.create({
          dropId: drop._id,
          userId: user._id,
          userName: user.name,
          tokenNumber: 3,
          status: "ADMITTED"
        }),
      (err) => err.code === 11000
    );
  });

  it("seeds two demo personas and all six demo drops with matching totalUnits", async () => {
    const first = await seedDatabase();
    assert.equal(first.usersCreated, 2);
    assert.equal(first.dropsCreated, 6);

    const aman = await User.findOne({ email: "aman@tatkalengine.dev" });
    const priya = await User.findOne({ email: "priya@tatkalengine.dev" });
    assert.ok(aman && aman.isDemoPersona === true);
    assert.ok(priya && priya.isDemoPersona === true);
    assert.equal(await bcrypt.compare("Demo@1234", aman.passwordHash), true);
    assert.equal(await bcrypt.compare("Demo@1234", priya.passwordHash), true);

    const expectedSlugs = [
      "12289-csmt-nagpur-duronto",
      "12951-mumbai-delhi-rajdhani",
      "12290-nagpur-csmt-duronto",
      "12002-delhi-bhopal-shatabdi",
      "12860-howrah-csmt-gitanjali",
      "12627-bengaluru-delhi-karnataka"
    ];

    for (const slug of expectedSlugs) {
      const drop = await DropEvent.findOne({ slug });
      assert.ok(drop, `Seeded drop ${slug} missing`);
      const count = await InventoryUnit.countDocuments({ dropId: drop._id });
      assert.equal(drop.totalUnits, count, `totalUnits mismatch for ${slug}`);
      assert.ok(count > 0);
    }

    const duronto = await DropEvent.findOne({ slug: "12289-csmt-nagpur-duronto" });
    const durontoSampleUnit = await InventoryUnit.findOne({ dropId: duronto._id, unitCode: "B1-01" });
    assert.equal(durontoSampleUnit.positionTag, "LB");
  });

  it("remains strictly idempotent and never resets existing bookings or booked seats", async () => {
    const aman = await User.findOne({ email: "aman@tatkalengine.dev" });
    const duronto = await DropEvent.findOne({ slug: "12289-csmt-nagpur-duronto" });
    const targetUnit = await InventoryUnit.findOne({ dropId: duronto._id, unitCode: "B1-01" });

    const booking = await Booking.create({
      pnr: "TE-KEEP99",
      dropId: duronto._id,
      userId: aman._id,
      userName: aman.name,
      unitIds: [targetUnit._id],
      unitCodes: [targetUnit.unitCode],
      sectionCode: targetUnit.sectionCode,
      totalAmountInr: targetUnit.priceInr,
      ticketState: "CNF"
    });

    await InventoryUnit.updateOne(
      { _id: targetUnit._id },
      {
        $set: {
          status: "BOOKED",
          bookedBy: aman._id,
          bookedByName: aman.name,
          bookingId: booking._id
        }
      }
    );

    const beforeUsers = await User.countDocuments();
    const beforeDrops = await DropEvent.countDocuments();
    const beforeUnits = await InventoryUnit.countDocuments();

    // Run seed again
    const secondRun = await seedDatabase();
    assert.equal(secondRun.usersCreated, 0);
    assert.equal(secondRun.dropsCreated, 0);
    assert.equal(secondRun.unitsInserted, 0);

    assert.equal(await User.countDocuments(), beforeUsers);
    assert.equal(await DropEvent.countDocuments(), beforeDrops);
    assert.equal(await InventoryUnit.countDocuments(), beforeUnits);

    const preservedUnit = await InventoryUnit.findById(targetUnit._id);
    const preservedBooking = await Booking.findOne({ pnr: "TE-KEEP99" });
    assert.equal(preservedUnit.status, "BOOKED");
    assert.equal(String(preservedUnit.bookingId), String(booking._id));
    assert.ok(preservedBooking, "Existing booking must not be deleted by re-seeding");
  });
});
