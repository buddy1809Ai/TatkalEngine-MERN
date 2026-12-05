process.env.JWT_SECRET = process.env.JWT_SECRET || "phase2-isolated-test-secret";

const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { MongoMemoryServer } = require("mongodb-memory-server");
const { io: ioClient } = require("socket.io-client");

const { connectDB, disconnectDB } = require("../config/db");
const { createApp } = require("../app");
const { initSocketServer } = require("../sockets/socketServer");
const { seedDatabase } = require("../services/seedService");
const queueService = require("../services/queueService");

const User = require("../models/User");
const DropEvent = require("../models/DropEvent");
const InventoryUnit = require("../models/InventoryUnit");
const QueueTicket = require("../models/QueueTicket");
const Booking = require("../models/Booking");
const TelemetryLog = require("../models/TelemetryLog");

async function api(baseUrl, path, { method = "GET", token = null, body = null } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

function waitForEvent(socket, eventName, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for socket event '${eventName}'`));
    }, timeoutMs);
    socket.once(eventName, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

describe("Phase 2 — Authentication, Drop Catalog & FIFO Waiting Room", () => {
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
    queueService.stopQueueProcessor();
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

  it("handles register, duplicate rejection, login, demo personas, and /api/auth/me safely", async () => {
    const reg = await api(baseUrl, "/api/auth/register", {
      method: "POST",
      body: { name: "Rohan Test", email: "  Rohan.Test@Example.com ", password: "Password123" }
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.success, true);
    assert.equal(reg.data.user.email, "rohan.test@example.com");
    assert.equal(reg.data.user.isDemoPersona, false);
    assert.equal(reg.data.user.passwordHash, undefined);
    assert.ok(reg.data.token);

    const dup = await api(baseUrl, "/api/auth/register", {
      method: "POST",
      body: { name: "Rohan Again", email: "rohan.test@example.com", password: "Password123" }
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.data.success, false);
    assert.equal(dup.data.code, "EMAIL_ALREADY_EXISTS");

    const badPass = await api(baseUrl, "/api/auth/login", {
      method: "POST",
      body: { email: "rohan.test@example.com", password: "WrongPassword" }
    });
    const badEmail = await api(baseUrl, "/api/auth/login", {
      method: "POST",
      body: { email: "nobody@example.com", password: "WrongPassword" }
    });
    assert.equal(badPass.status, 401);
    assert.equal(badEmail.status, 401);
    assert.equal(badPass.data.message, badEmail.data.message, "Login must not leak email existence");

    const goodLogin = await api(baseUrl, "/api/auth/login", {
      method: "POST",
      body: { email: "rohan.test@example.com", password: "Password123" }
    });
    assert.equal(goodLogin.status, 200);
    assert.equal(goodLogin.data.user.passwordHash, undefined);

    const demoAman = await api(baseUrl, "/api/auth/demo", {
      method: "POST",
      body: { persona: "Aman" }
    });
    assert.equal(demoAman.status, 200);
    assert.equal(demoAman.data.user.email, "aman@tatkalengine.dev");
    assert.equal(demoAman.data.user.isDemoPersona, true);
    assert.equal(await User.countDocuments({ isDemoPersona: true }), 2);

    const unauthMe = await api(baseUrl, "/api/auth/me");
    assert.equal(unauthMe.status, 401);

    const me = await api(baseUrl, "/api/auth/me", { token: demoAman.data.token });
    assert.equal(me.status, 200);
    assert.equal(me.data.user.name, "Aman");
    assert.equal(me.data.user.passwordHash, undefined);
  });

  it("queries drop catalog with category/search filters and returns sanitized unit layouts", async () => {
    const allRes = await api(baseUrl, "/api/drops");
    assert.equal(allRes.status, 200);
    assert.equal(allRes.data.drops.length, 6);
    for (const d of allRes.data.drops) {
      assert.equal(d.queueSequence, undefined, "Internal queueSequence must not be exposed");
      assert.equal(d.availableCount, d.totalUnits);
    }

    const railRes = await api(baseUrl, "/api/drops?category=EXPRESS_TATKAL&search=Nagpur");
    assert.equal(railRes.status, 200);
    assert.ok(railRes.data.drops.length >= 1);
    assert.ok(railRes.data.drops.some((d) => d.slug === "12289-csmt-nagpur-duronto"));

    const badCat = await api(baseUrl, "/api/drops?category=UNKNOWN");
    assert.equal(badCat.status, 400);

    const missing = await api(baseUrl, "/api/drops/does-not-exist");
    assert.equal(missing.status, 404);

    // Put a HELD & BOOKED unit in DB and ensure sensitive IDs/tokens stay redacted on /units
    const drop = await DropEvent.findOne({ slug: "12289-csmt-nagpur-duronto" });
    const aman = await User.findOne({ email: "aman@tatkalengine.dev" });
    await InventoryUnit.updateOne(
      { dropId: drop._id, unitCode: "B1-01" },
      {
        $set: {
          status: "HELD",
          heldBy: aman._id,
          heldByName: "Aman",
          holdToken: "secret-hold-token",
          holdExpiresAt: new Date(Date.now() + 60000)
        }
      }
    );

    const details = await api(baseUrl, "/api/drops/12289-csmt-nagpur-duronto");
    assert.equal(details.status, 200);
    assert.equal(details.data.drop.heldCount, 1);
    assert.equal(details.data.drop.availableCount, details.data.drop.totalUnits - 1);

    const unitsRes = await api(baseUrl, "/api/drops/12289-csmt-nagpur-duronto/units?section=3A&page=1&limit=10");
    assert.equal(unitsRes.status, 200);
    assert.equal(unitsRes.data.units.length, 10);
    assert.equal(unitsRes.data.pagination.total, 16);
    const heldUnit = unitsRes.data.units.find((u) => u.unitCode === "B1-01");
    assert.ok(heldUnit);
    assert.equal(heldUnit.status, "HELD");
    assert.equal(heldUnit.heldBy, undefined);
    assert.equal(heldUnit.holdToken, undefined);
    assert.equal(heldUnit.heldByName, undefined);
    assert.equal(heldUnit.bookedBy, undefined);
  });

  it("assigns atomic FIFO tokens, deduplicates concurrent joins, and enforces strict FIFO admission", async () => {
    const slug = "12289-csmt-nagpur-duronto";
    const amanRes = await api(baseUrl, "/api/auth/demo", { method: "POST", body: { persona: "Aman" } });
    const priyaRes = await api(baseUrl, "/api/auth/demo", { method: "POST", body: { persona: "Priya" } });
    const u3Res = await api(baseUrl, "/api/auth/register", {
      method: "POST",
      body: { name: "User Three", email: "u3@test.dev", password: "Password123" }
    });

    const badDrop = await api(baseUrl, "/api/queue/nonexistent-drop/join", {
      method: "POST",
      token: amanRes.data.token
    });
    assert.equal(badDrop.status, 404);

    // Concurrent duplicate joins for Aman must produce exactly 1 active QueueTicket
    const concurrentAman = await Promise.all(
      Array.from({ length: 8 }, () =>
        api(baseUrl, `/api/queue/${slug}/join`, { method: "POST", token: amanRes.data.token })
      )
    );
    const distinctTokensForAman = new Set(concurrentAman.map((r) => r.data.tokenNumber));
    assert.equal(distinctTokensForAman.size, 1);

    const joinPriya = await api(baseUrl, `/api/queue/${slug}/join`, {
      method: "POST",
      token: priyaRes.data.token
    });
    const joinU3 = await api(baseUrl, `/api/queue/${slug}/join`, {
      method: "POST",
      token: u3Res.data.token
    });
    assert.equal(joinPriya.status, 201);
    assert.equal(joinU3.status, 201);

    const amanTokenNum = [...distinctTokensForAman][0];
    assert.ok(amanTokenNum < joinPriya.data.tokenNumber);
    assert.ok(joinPriya.data.tokenNumber < joinU3.data.tokenNumber);
    assert.equal(joinPriya.data.peopleAhead, 1);
    assert.equal(joinPriya.data.position, 2);
    assert.equal(joinU3.data.peopleAhead, 2);
    assert.equal(joinU3.data.position, 3);

    // Re-joining returns existing active ticket
    const repeatU3 = await api(baseUrl, `/api/queue/${slug}/join`, {
      method: "POST",
      token: u3Res.data.token
    });
    assert.equal(repeatU3.status, 200);
    assert.equal(repeatU3.data.created, false);
    assert.equal(repeatU3.data.tokenNumber, joinU3.data.tokenNumber);

    // Set waitingRoomBatchSize to 2 cleanly and verify FIFO batch admission
    const drop = await DropEvent.findOneAndUpdate(
      { slug },
      { $set: { waitingRoomBatchSize: 2 } },
      { new: true }
    );

    const batch1 = await queueService.processBatchAdmission(drop._id);
    assert.equal(batch1.admittedCount, 2);
    assert.deepEqual(
      batch1.admittedTickets.map((t) => t.tokenNumber),
      [amanTokenNum, joinPriya.data.tokenNumber]
    );

    // Aman & Priya are now ADMITTED; User 3 moved cleanly to position #1 (peopleAhead: 0)
    const statusAman = await api(baseUrl, `/api/queue/${slug}/status`, { token: amanRes.data.token });
    const statusU3 = await api(baseUrl, `/api/queue/${slug}/status`, { token: u3Res.data.token });
    assert.equal(statusAman.status, 200);
    assert.equal(statusAman.data.status, "ADMITTED");
    assert.ok(statusAman.data.admittedAt);
    assert.ok(statusAman.data.expiresAt);
    assert.equal(statusU3.data.status, "WAITING");
    assert.equal(statusU3.data.position, 1);
    assert.equal(statusU3.data.peopleAhead, 0);

    // Re-running batch admits only User 3 and never re-admits Aman/Priya
    const batch2 = await queueService.processBatchAdmission(drop._id);
    assert.equal(batch2.admittedCount, 1);
    assert.equal(batch2.admittedTickets[0].tokenNumber, joinU3.data.tokenNumber);

    // Attempting to leave an ADMITTED ticket fails with 409
    const leaveAdmitted = await api(baseUrl, `/api/queue/${slug}/leave`, {
      method: "DELETE",
      token: amanRes.data.token
    });
    assert.equal(leaveAdmitted.status, 409);

    // Simulate expired ADMITTED ticket -> /status returns 410, and user can rejoin cleanly
    await QueueTicket.updateOne(
      { _id: statusAman.data.ticketId },
      { $set: { expiresAt: new Date(Date.now() - 5000) } }
    );
    const expiredStatus = await api(baseUrl, `/api/queue/${slug}/status`, { token: amanRes.data.token });
    assert.equal(expiredStatus.status, 410);
    assert.equal(expiredStatus.data.code, "QUEUE_TICKET_EXPIRED");

    // User 4 joins and leaves WAITING queue without touching others
    const u4Res = await api(baseUrl, "/api/auth/register", {
      method: "POST",
      body: { name: "User Four", email: "u4@test.dev", password: "Password123" }
    });
    await api(baseUrl, `/api/queue/${slug}/join`, { method: "POST", token: u4Res.data.token });
    const leaveU4 = await api(baseUrl, `/api/queue/${slug}/leave`, {
      method: "DELETE",
      token: u4Res.data.token
    });
    assert.equal(leaveU4.status, 200);
    assert.equal(leaveU4.data.status, "EXPIRED");
  });

  it("verifies JWT on Socket.io handshake and emits safe room-scoped queue events", async () => {
    const slug = "12289-csmt-nagpur-duronto";
    const amanRes = await api(baseUrl, "/api/auth/demo", { method: "POST", body: { persona: "Aman" } });
    const priyaRes = await api(baseUrl, "/api/auth/demo", { method: "POST", body: { persona: "Priya" } });

    // Unauthenticated socket rejected
    await assert.rejects(
      () =>
        new Promise((resolve, reject) => {
          const badSocket = ioClient(baseUrl, { transports: ["websocket"], reconnection: false });
          badSocket.on("connect", () => {
            badSocket.disconnect();
            resolve("connected");
          });
          badSocket.on("connect_error", (err) => {
            badSocket.disconnect();
            reject(err);
          });
        })
    );

    // Aman & Priya join REST waiting room first
    await api(baseUrl, `/api/queue/${slug}/join`, { method: "POST", token: amanRes.data.token });
    await api(baseUrl, `/api/queue/${slug}/join`, { method: "POST", token: priyaRes.data.token });

    const sAman = ioClient(baseUrl, {
      auth: { token: amanRes.data.token },
      transports: ["websocket"],
      reconnection: false
    });
    const sPriya = ioClient(baseUrl, {
      auth: { token: priyaRes.data.token },
      transports: ["websocket"],
      reconnection: false
    });

    await Promise.all([waitForEvent(sAman, "connect"), waitForEvent(sPriya, "connect")]);

    const amanPosPromise = waitForEvent(sAman, "queue-position");
    const priyaPosPromise = waitForEvent(sPriya, "queue-position");
    sAman.emit("queue:join-room", { dropSlug: slug });
    sPriya.emit("queue:join-room", { dropSlug: slug });

    const [amanInitialPos, priyaInitialPos] = await Promise.all([amanPosPromise, priyaPosPromise]);
    assert.equal(amanInitialPos.position, 1);
    assert.equal(priyaInitialPos.position, 2);
    assert.equal(amanInitialPos.email, undefined);
    assert.equal(amanInitialPos.userId, undefined);

    // Admit batch of 1 -> Aman gets queue-admitted, Priya gets updated queue-position (1), room gets queue-batch-admitted
    const amanAdmittedPromise = waitForEvent(sAman, "queue-admitted");
    const priyaUpdatedPromise = waitForEvent(sPriya, "queue-position");
    const batchNoticePromise = waitForEvent(sPriya, "queue-batch-admitted");

    const drop = await DropEvent.findOne({ slug });
    await queueService.processBatchAdmission(drop._id, { io: ioServer, batchSize: 1 });

    const [admittedPayload, priyaUpdated, batchNotice] = await Promise.all([
      amanAdmittedPromise,
      priyaUpdatedPromise,
      batchNoticePromise
    ]);

    assert.equal(admittedPayload.status, "ADMITTED");
    assert.equal(admittedPayload.dropSlug, slug);
    assert.equal(priyaUpdated.position, 1);
    assert.equal(priyaUpdated.peopleAhead, 0);
    assert.equal(batchNotice.admittedCount, 1);

    sAman.disconnect();
    sPriya.disconnect();
  });
});
