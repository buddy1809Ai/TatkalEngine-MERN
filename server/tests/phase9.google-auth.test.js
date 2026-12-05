const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { MongoMemoryServer } = require("mongodb-memory-server");

const { connectDB, disconnectDB } = require("../config/db");
const { createApp } = require("../app");
const User = require("../models/User");
const DropEvent = require("../models/DropEvent");
const InventoryUnit = require("../models/InventoryUnit");
const MovieShow = require("../models/MovieShow");
const MovieSeat = require("../models/MovieSeat");
const { seedDatabase } = require("../services/seedService");
const { setGoogleTokenVerifierForTests } = require("../services/googleAuthService");

const TEST_CLIENT_ID = "1234567890-testclient.apps.googleusercontent.com";

describe("Phase 9 — Google Identity Services Verification, User Safety & JWT Interoperability", () => {
  let mongod;
  let server;
  let baseUrl;

  before(async () => {
    process.env.JWT_SECRET = "google-auth-test-secret-key-2026";
    process.env.GOOGLE_CLIENT_ID = TEST_CLIENT_ID;

    mongod = await MongoMemoryServer.create();
    await connectDB(mongod.getUri());
    await Promise.all([
      User.syncIndexes(),
      DropEvent.syncIndexes(),
      InventoryUnit.syncIndexes(),
      MovieShow.syncIndexes(),
      MovieSeat.syncIndexes()
    ]);
    await seedDatabase();

    const app = createApp();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  beforeEach(() => {
    process.env.GOOGLE_CLIENT_ID = TEST_CLIENT_ID;
    setGoogleTokenVerifierForTests(null);
  });

  after(async () => {
    setGoogleTokenVerifierForTests(null);
    delete process.env.GOOGLE_CLIENT_ID;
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

  it("1–2: authenticates new Google user, persists subject identifier, and matches returning user without duplication", async () => {
    const validPayload = {
      sub: "google-sub-991100",
      email: "rohan.google@example.com",
      email_verified: true,
      name: "Rohan Patil",
      picture: "https://example.com/avatar.jpg",
      aud: TEST_CLIENT_ID,
      iss: "https://accounts.google.com",
      exp: Math.floor(Date.now() / 1000) + 3600
    };

    setGoogleTokenVerifierForTests(async ({ idToken }) => {
      assert.equal(idToken, "mock-valid-google-token-1");
      return validPayload;
    });

    const firstRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: "mock-valid-google-token-1" })
    });
    const first = await firstRes.json();
    assert.equal(firstRes.status, 201);
    assert.equal(first.isNewUser, true);
    assert.equal(first.user.authProvider, "GOOGLE");
    assert.equal(first.user.email, "rohan.google@example.com");
    assert.ok(first.token);

    // Second login with same sub -> returning user (200 OK, exact same user id, 1 doc in DB)
    const secondRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: "mock-valid-google-token-1" })
    });
    const second = await secondRes.json();
    assert.equal(secondRes.status, 200);
    assert.equal(second.isNewUser, false);
    assert.equal(second.user.id, first.user.id);
    assert.equal(await User.countDocuments({ googleId: "google-sub-991100" }), 1);

    // Issued JWT accesses Railway, Movie & Lab protected APIs seamlessly
    const [meRes, bookingsRes, moviesBookingsRes, labRes] = await Promise.all([
      fetch(`${baseUrl}/api/auth/me`, { headers: { Authorization: `Bearer ${second.token}` } }),
      fetch(`${baseUrl}/api/bookings/my`, { headers: { Authorization: `Bearer ${second.token}` } }),
      fetch(`${baseUrl}/api/movies/bookings/my`, { headers: { Authorization: `Bearer ${second.token}` } }),
      fetch(`${baseUrl}/api/lab/telemetry?limit=5`, { headers: { Authorization: `Bearer ${second.token}` } })
    ]);
    assert.equal(meRes.status, 200);
    assert.equal(bookingsRes.status, 200);
    assert.equal(moviesBookingsRes.status, 200);
    assert.equal(labRes.status, 200);

    // Attempting password login on a Google-only user returns crisp 401 without server error
    const pwRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "rohan.google@example.com", password: "anyPassword123" })
    });
    assert.equal(pwRes.status, 401);
    const pwBody = await pwRes.json();
    assert.equal(pwBody.code, "GOOGLE_ONLY_ACCOUNT");
  });

  it("3–6: rejects invalid token, wrong audience, expired token, and unverified email cleanly", async () => {
    // Missing token -> 400
    const missingRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({})
    });
    assert.equal(missingRes.status, 400);

    // Invalid token thrown by google-auth-library -> 401
    setGoogleTokenVerifierForTests(async () => {
      throw new Error("Wrong number of segments in token");
    });
    const invalidRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: "bad-jwt" })
    });
    assert.equal(invalidRes.status, 401);

    // Wrong audience -> 401
    setGoogleTokenVerifierForTests(async () => ({
      sub: "sub-wrong-aud",
      email: "aud@example.com",
      email_verified: true,
      aud: "9999-different-app.apps.googleusercontent.com",
      iss: "https://accounts.google.com",
      exp: Math.floor(Date.now() / 1000) + 300
    }));
    const wrongAudRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: "token-wrong-aud" })
    });
    assert.equal(wrongAudRes.status, 401);

    // Expired token -> 401
    setGoogleTokenVerifierForTests(async () => ({
      sub: "sub-expired",
      email: "exp@example.com",
      email_verified: true,
      aud: TEST_CLIENT_ID,
      iss: "https://accounts.google.com",
      exp: Math.floor(Date.now() / 1000) - 60
    }));
    const expRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: "token-expired" })
    });
    assert.equal(expRes.status, 401);

    // Unverified email -> 403
    setGoogleTokenVerifierForTests(async () => ({
      sub: "sub-unverified",
      email: "unverified@example.com",
      email_verified: false,
      aud: TEST_CLIENT_ID,
      iss: "https://accounts.google.com",
      exp: Math.floor(Date.now() / 1000) + 300
    }));
    const unverifiedRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: "token-unverified" })
    });
    assert.equal(unverifiedRes.status, 403);
  });

  it("7–8: blocks silent email takeover against local password accounts and allows explicit authenticated linking", async () => {
    // Register local account
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Local Owner",
        email: "collision@example.com",
        password: "Password@123"
      })
    });
    const reg = await regRes.json();
    assert.equal(regRes.status, 201);

    // Unauthenticated Google login for same email must NOT silently merge -> 409 ACCOUNT_LINK_REQUIRED
    setGoogleTokenVerifierForTests(async () => ({
      sub: "google-sub-collision",
      email: "collision@example.com",
      email_verified: true,
      name: "Google Pretender",
      aud: TEST_CLIENT_ID,
      iss: "https://accounts.google.com",
      exp: Math.floor(Date.now() / 1000) + 300
    }));

    const collisionRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: "token-collision" })
    });
    const collisionBody = await collisionRes.json();
    assert.equal(collisionRes.status, 409);
    assert.equal(collisionBody.code, "ACCOUNT_LINK_REQUIRED");

    // Once user authenticates with their password and explicitly calls /api/auth/google/link, linking succeeds
    const linkRes = await fetch(`${baseUrl}/api/auth/google/link`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${reg.token}`
      },
      body: JSON.stringify({ idToken: "token-collision" })
    });
    const linkBody = await linkRes.json();
    assert.equal(linkRes.status, 200);
    assert.equal(linkBody.user.authProvider, "LOCAL_AND_GOOGLE");
    assert.equal(linkBody.user.hasGoogleLinked, true);

    // Existing email/password + Demo login continue working
    const demoRes = await fetch(`${baseUrl}/api/auth/demo`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ persona: "aman" })
    });
    assert.equal(demoRes.status, 200);
  });

  it("9: completes full Railway Tatkal & Movie booking flows using a Google-authenticated user's JWT and reports /google/config status safely", async () => {
    // Missing configuration fails safely on POST /api/auth/google and reports configured: false
    delete process.env.GOOGLE_CLIENT_ID;
    const cfgDisabledRes = await fetch(`${baseUrl}/api/auth/google/config`);
    const cfgDisabled = await cfgDisabledRes.json();
    assert.equal(cfgDisabledRes.status, 200);
    assert.equal(cfgDisabled.configured, false);
    assert.equal(cfgDisabled.enabled, false);
    assert.equal(cfgDisabled.clientId, "");

    const unconfiguredAuthRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: "mock-token" })
    });
    assert.equal(unconfiguredAuthRes.status, 503);
    const unconfiguredBody = await unconfiguredAuthRes.json();
    assert.equal(unconfiguredBody.code, "GOOGLE_AUTH_NOT_CONFIGURED");

    // Restoring GOOGLE_CLIENT_ID exposes configured: true + enabled status + public clientId cleanly
    process.env.GOOGLE_CLIENT_ID = TEST_CLIENT_ID;
    const cfgEnabledRes = await fetch(`${baseUrl}/api/auth/google/config`);
    const cfgEnabled = await cfgEnabledRes.json();
    assert.equal(cfgEnabledRes.status, 200);
    assert.equal(cfgEnabled.configured, true);
    assert.equal(cfgEnabled.enabled, true);
    assert.equal(cfgEnabled.clientId, TEST_CLIENT_ID);

    // Authenticate Google user
    setGoogleTokenVerifierForTests(async () => ({
      sub: "google-sub-booker-777",
      email: "booker.google@example.com",
      email_verified: true,
      name: "Meera Google",
      aud: TEST_CLIENT_ID,
      iss: "https://accounts.google.com",
      exp: Math.floor(Date.now() / 1000) + 600
    }));

    const gRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: "mock-google-booker-token" })
    });
    const gAuth = await gRes.json();
    assert.equal(gRes.status, 201);
    assert.ok(gAuth.token);

    // A) Full Railway Booking Flow: hold -> confirm -> /my -> cancel
    const railwaySlug = "12951-mumbai-delhi-rajdhani";
    const drop = await DropEvent.findOne({ slug: railwaySlug });
    assert.ok(drop, "Seeded Railway drop must exist");
    const openUnit = await InventoryUnit.findOne({
      dropId: drop._id,
      sectionCode: "3A",
      status: "AVAILABLE"
    }).sort({ unitCode: 1 });
    assert.ok(openUnit, "Expected an AVAILABLE Railway unit");

    const rHoldRes = await fetch(`${baseUrl}/api/bookings/hold`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${gAuth.token}`
      },
      body: JSON.stringify({
        dropSlug: railwaySlug,
        unitIds: [String(openUnit._id)],
        passengers: [{ name: "Meera Google", age: 25, preference: "LB" }]
      })
    });
    const rHold = await rHoldRes.json();
    assert.equal(rHoldRes.status, 201);
    assert.ok(rHold.holdToken);

    const rConfirmRes = await fetch(`${baseUrl}/api/bookings/confirm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${gAuth.token}`,
        "Idempotency-Key": `google-rail-${Date.now()}`
      },
      body: JSON.stringify({
        holdToken: rHold.holdToken,
        paymentMethod: "UPI"
      })
    });
    const rConfirm = await rConfirmRes.json();
    assert.equal(rConfirmRes.status, 201);
    assert.ok(rConfirm.pnr);
    assert.equal(rConfirm.booking.ticketState, "CNF");

    const rMyRes = await fetch(`${baseUrl}/api/bookings/my`, {
      headers: { Authorization: `Bearer ${gAuth.token}` }
    });
    const rMy = await rMyRes.json();
    assert.equal(rMyRes.status, 200);
    assert.ok(rMy.bookings.some((b) => b.pnr === rConfirm.pnr));

    const rCancelRes = await fetch(`${baseUrl}/api/bookings/${rConfirm.booking.id}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${gAuth.token}` }
    });
    const rCancel = await rCancelRes.json();
    assert.equal(rCancelRes.status, 200);
    assert.equal(rCancel.booking.ticketState, "CANCELLED");

    // B) Full Movie Booking Flow: movie details -> show seats -> hold -> confirm -> /my -> cancel
    const mvDetRes = await fetch(`${baseUrl}/api/movies/pushpa-2-the-rule?city=Nagpur`);
    const mvDet = await mvDetRes.json();
    assert.equal(mvDetRes.status, 200);
    const show = mvDet.cinemas[0].shows[0];

    const mvSeatsRes = await fetch(`${baseUrl}/api/movies/shows/${show.id}/seats`);
    const mvSeats = await mvSeatsRes.json();
    const openSeat = mvSeats.seats.find((s) => s.status === "AVAILABLE");
    assert.ok(openSeat, "Expected an AVAILABLE movie seat");

    const mvHoldRes = await fetch(`${baseUrl}/api/movies/shows/${show.id}/hold`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${gAuth.token}`
      },
      body: JSON.stringify({ seatIds: [openSeat.id] })
    });
    const mvHold = await mvHoldRes.json();
    assert.equal(mvHoldRes.status, 201);

    const mvConfirmRes = await fetch(`${baseUrl}/api/movies/confirm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${gAuth.token}`,
        "Idempotency-Key": `google-movie-${Date.now()}`
      },
      body: JSON.stringify({
        holdToken: mvHold.holdToken,
        paymentMethod: "CARD"
      })
    });
    const mvConfirm = await mvConfirmRes.json();
    assert.equal(mvConfirmRes.status, 201);
    assert.ok(mvConfirm.bookingReference);

    const mvMyRes = await fetch(`${baseUrl}/api/movies/bookings/my`, {
      headers: { Authorization: `Bearer ${gAuth.token}` }
    });
    const mvMy = await mvMyRes.json();
    assert.equal(mvMyRes.status, 200);
    assert.ok(mvMy.bookings.some((b) => b.bookingReference === mvConfirm.bookingReference));

    const mvCancelRes = await fetch(`${baseUrl}/api/movies/bookings/${mvConfirm.booking.id}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${gAuth.token}` }
    });
    const mvCancel = await mvCancelRes.json();
    assert.equal(mvCancelRes.status, 200);
    assert.equal(mvCancel.booking.bookingStatus, "CANCELLED");

    // C) Guards against mismatched-email linking (403) and already-claimed Google subject (409)
    const otherRegRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Another Local User",
        email: "another.local@example.com",
        password: "Password@123"
      })
    });
    const otherReg = await otherRegRes.json();
    assert.equal(otherRegRes.status, 201);

    // Email mismatch -> 403 LINK_EMAIL_MISMATCH
    const mismatchLinkRes = await fetch(`${baseUrl}/api/auth/google/link`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${otherReg.token}`
      },
      body: JSON.stringify({ idToken: "mock-google-booker-token" })
    });
    const mismatchBody = await mismatchLinkRes.json();
    assert.equal(mismatchLinkRes.status, 403);
    assert.equal(mismatchBody.code, "LINK_EMAIL_MISMATCH");

    // Matching email but Google subject already linked to Meera -> 409 GOOGLE_ALREADY_LINKED
    setGoogleTokenVerifierForTests(async () => ({
      sub: "google-sub-booker-777",
      email: "another.local@example.com",
      email_verified: true,
      name: "Another Local User",
      aud: TEST_CLIENT_ID,
      iss: "https://accounts.google.com",
      exp: Math.floor(Date.now() / 1000) + 600
    }));
    const dupSubLinkRes = await fetch(`${baseUrl}/api/auth/google/link`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${otherReg.token}`
      },
      body: JSON.stringify({ idToken: "mock-google-dup-sub-token" })
    });
    const dupSubBody = await dupSubLinkRes.json();
    assert.equal(dupSubLinkRes.status, 409);
    assert.equal(dupSubBody.code, "GOOGLE_ALREADY_LINKED");
  });
});
