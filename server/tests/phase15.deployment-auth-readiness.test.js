process.env.JWT_SECRET = process.env.JWT_SECRET || "phase15-readiness-test-secret-2026";

const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { MongoMemoryServer } = require("mongodb-memory-server");

const { connectDB, disconnectDB } = require("../config/db");
const { createApp } = require("../app");
const { parseAllowedOrigins } = require("../utils/corsOrigins");
const User = require("../models/User");
const { setGoogleTokenVerifierForTests } = require("../services/googleAuthService");

const TEST_CLIENT_ID = "9876543210-phase15test.apps.googleusercontent.com";

describe("Phase 15 — Railway Deployment Readiness, CORS Safety & Account Linking Continuity", () => {
  let mongod;
  let server;
  let baseUrl;
  let originalClientUrl;
  let originalGoogleClientId;

  before(async () => {
    originalClientUrl = process.env.CLIENT_URL;
    originalGoogleClientId = process.env.GOOGLE_CLIENT_ID;
    process.env.CLIENT_URL = "https://tatkal-client.vercel.app/, http://localhost:5173/";
    process.env.GOOGLE_CLIENT_ID = TEST_CLIENT_ID;

    mongod = await MongoMemoryServer.create();
    await connectDB(mongod.getUri());
    await User.syncIndexes();

    const app = createApp();
    assert.equal(app.get("trust proxy"), 1);

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  beforeEach(() => {
    process.env.GOOGLE_CLIENT_ID = TEST_CLIENT_ID;
    setGoogleTokenVerifierForTests(null);
  });

  after(async () => {
    setGoogleTokenVerifierForTests(null);
    if (originalClientUrl === undefined) delete process.env.CLIENT_URL;
    else process.env.CLIENT_URL = originalClientUrl;

    if (originalGoogleClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = originalGoogleClientId;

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

  it("1: parses multi-origin CLIENT_URL without trailing slashes and rejects unauthorized browser origins", async () => {
    assert.deepEqual(
      parseAllowedOrigins("https://tatkal-client.vercel.app/, http://localhost:5173/ , "),
      ["https://tatkal-client.vercel.app", "http://localhost:5173"]
    );
    assert.deepEqual(
      parseAllowedOrigins('"https://tatkal-engine-mern.vercel.app/trains"'),
      ["https://tatkal-engine-mern.vercel.app"]
    );

    const allowedRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: "https://tatkal-client.vercel.app" }
    });
    assert.equal(allowedRes.status, 200);
    assert.equal(
      allowedRes.headers.get("access-control-allow-origin"),
      "https://tatkal-client.vercel.app"
    );
    const allowedHealthBody = await allowedRes.json();
    assert.equal(allowedHealthBody.cors.configuredOriginsCount, 2);
    assert.equal(allowedHealthBody.cors.usingDefaultLocalhostOnly, false);

    // Preflight OPTIONS from allowed Vercel origin including Idempotency-Key & Authorization must pass
    const preflightRes = await fetch(`${baseUrl}/api/bookings/confirm`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://tatkal-client.vercel.app",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type,idempotency-key"
      }
    });
    assert.equal(preflightRes.status, 204);
    assert.equal(
      preflightRes.headers.get("access-control-allow-origin"),
      "https://tatkal-client.vercel.app"
    );
    assert.equal(preflightRes.headers.get("access-control-allow-credentials"), "true");

    const devRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: "http://localhost:5173" }
    });
    assert.equal(devRes.status, 200);
    assert.equal(devRes.headers.get("access-control-allow-origin"), "http://localhost:5173");

    const blockedRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: "https://untrusted.example.com" }
    });
    const blockedBody = await blockedRes.json();
    assert.equal(blockedRes.status, 403);
    assert.equal(blockedBody.code, "CORS_ORIGIN_FORBIDDEN");
    assert.equal(blockedRes.headers.get("access-control-allow-origin"), null);
  });

  it("2: filters placeholder GOOGLE_CLIENT_ID values safely and reports configured status accurately", async () => {
    process.env.GOOGLE_CLIENT_ID = "replace-with-google-web-client-id.apps.googleusercontent.com";
    const placeholderRes = await fetch(`${baseUrl}/api/auth/google/config`);
    const placeholderBody = await placeholderRes.json();
    assert.equal(placeholderRes.status, 200);
    assert.equal(placeholderBody.configured, false);
    assert.equal(placeholderBody.clientId, "");

    process.env.GOOGLE_CLIENT_ID = TEST_CLIENT_ID;
    const validRes = await fetch(`${baseUrl}/api/auth/google/config`);
    const validBody = await validRes.json();
    assert.equal(validRes.status, 200);
    assert.equal(validBody.configured, true);
    assert.equal(validBody.clientId, TEST_CLIENT_ID);
  });

  it("3: preserves identical user identity when a password user explicitly links Google and supports both auth methods afterward", async () => {
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Kabir Verma",
        email: "kabir.verma@example.com",
        password: "Password@2026"
      })
    });
    const regBody = await regRes.json();
    assert.equal(regRes.status, 201);
    assert.equal(regBody.user.authProvider, "LOCAL");
    assert.equal(regBody.user.hasGoogleLinked, false);

    setGoogleTokenVerifierForTests(async () => ({
      sub: "google-sub-kabir-001",
      email: "kabir.verma@example.com",
      email_verified: true,
      name: "Kabir Verma",
      picture: "https://lh3.googleusercontent.com/kabir-avatar",
      aud: TEST_CLIENT_ID,
      iss: "https://accounts.google.com",
      exp: Math.floor(Date.now() / 1000) + 3600
    }));

    // Unlinked Google login on existing local email must block silent merge (409)
    const collisionRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: "mock-kabir-token" })
    });
    const collisionBody = await collisionRes.json();
    assert.equal(collisionRes.status, 409);
    assert.equal(collisionBody.code, "ACCOUNT_LINK_REQUIRED");

    // Authenticated link upgrades account cleanly to LOCAL_AND_GOOGLE
    const linkRes = await fetch(`${baseUrl}/api/auth/google/link`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${regBody.token}`
      },
      body: JSON.stringify({ idToken: "mock-kabir-token" })
    });
    const linkBody = await linkRes.json();
    assert.equal(linkRes.status, 200);
    assert.equal(linkBody.user.id, regBody.user.id);
    assert.equal(linkBody.user.authProvider, "LOCAL_AND_GOOGLE");
    assert.equal(linkBody.user.hasGoogleLinked, true);

    // Subsequent Google login returns the exact same account id
    const googleAfterLinkRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: "mock-kabir-token" })
    });
    const googleAfterLink = await googleAfterLinkRes.json();
    assert.equal(googleAfterLinkRes.status, 200);
    assert.equal(googleAfterLink.user.id, regBody.user.id);

    // Original password login continues working seamlessly
    const pwAfterLinkRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "kabir.verma@example.com",
        password: "Password@2026"
      })
    });
    const pwAfterLink = await pwAfterLinkRes.json();
    assert.equal(pwAfterLinkRes.status, 200);
    assert.equal(pwAfterLink.user.id, regBody.user.id);
  });
});
