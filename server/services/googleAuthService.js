const { OAuth2Client } = require("google-auth-library");
const { createHttpError } = require("../middleware/errorHandler");

const ALLOWED_ISSUERS = new Set(["accounts.google.com", "https://accounts.google.com"]);

let cachedClient = null;
let cachedClientId = "";
let customVerifierForTests = null;

function getConfiguredGoogleClientId() {
  const clientId = String(process.env.GOOGLE_CLIENT_ID || "").trim();
  if (!clientId || /<.*>|replace-with/i.test(clientId)) {
    return null;
  }
  return clientId;
}

function getOAuthClient(clientId) {
  if (!cachedClient || cachedClientId !== clientId) {
    cachedClient = new OAuth2Client(clientId);
    cachedClientId = clientId;
  }
  return cachedClient;
}

function setGoogleTokenVerifierForTests(fn) {
  customVerifierForTests = typeof fn === "function" ? fn : null;
}

/**
 * Verifies a Google ID token strictly on the backend using google-auth-library
 * (validates signature, audience, issuer, expiry, email verification, and sub).
 */
async function verifyGoogleIdToken(idToken) {
  const cleanToken = String(idToken || "").trim();
  if (!cleanToken) {
    throw createHttpError(400, "Google ID token is required.", "MISSING_GOOGLE_TOKEN");
  }

  const clientId = getConfiguredGoogleClientId();
  if (!clientId) {
    throw createHttpError(
      503,
      "Google Sign-In is not configured on the backend (GOOGLE_CLIENT_ID missing).",
      "GOOGLE_AUTH_NOT_CONFIGURED"
    );
  }

  let payload;
  try {
    if (customVerifierForTests) {
      payload = await customVerifierForTests({ idToken: cleanToken, audience: clientId });
    } else {
      const client = getOAuthClient(clientId);
      const ticket = await client.verifyIdToken({
        idToken: cleanToken,
        audience: clientId
      });
      payload = ticket.getPayload();
    }
  } catch (err) {
    const msg = String(err?.message || "");
    if (/expired/i.test(msg)) {
      throw createHttpError(401, "Google ID token has expired. Please sign in again.", "GOOGLE_TOKEN_EXPIRED");
    }
    if (/audience|recipient/i.test(msg)) {
      throw createHttpError(401, "Google token audience mismatch.", "INVALID_GOOGLE_AUDIENCE");
    }
    throw createHttpError(401, "Invalid Google ID token.", "INVALID_GOOGLE_TOKEN");
  }

  if (!payload || typeof payload !== "object") {
    throw createHttpError(401, "Invalid Google ID token payload.", "INVALID_GOOGLE_TOKEN");
  }

  if (payload.aud !== clientId) {
    throw createHttpError(401, "Google token audience does not match GOOGLE_CLIENT_ID.", "INVALID_GOOGLE_AUDIENCE");
  }

  if (!ALLOWED_ISSUERS.has(String(payload.iss || "").trim())) {
    throw createHttpError(401, "Untrusted Google token issuer.", "INVALID_GOOGLE_ISSUER");
  }

  const expMs = Number(payload.exp || 0) * 1000;
  if (!Number.isFinite(expMs) || expMs <= Date.now()) {
    throw createHttpError(401, "Google ID token has expired.", "GOOGLE_TOKEN_EXPIRED");
  }

  if (payload.email_verified !== true) {
    throw createHttpError(
      403,
      "Google account email must be verified before signing in.",
      "GOOGLE_EMAIL_UNVERIFIED"
    );
  }

  const sub = String(payload.sub || "").trim();
  const email = String(payload.email || "").trim().toLowerCase();
  if (!sub || !email) {
    throw createHttpError(401, "Google token is missing subject identifier or email.", "INVALID_GOOGLE_TOKEN");
  }

  const rawName = String(payload.name || email.split("@")[0] || "Google User").trim();
  const safeName = rawName.length >= 2 ? rawName.slice(0, 80) : `${rawName} User`.slice(0, 80);

  return {
    googleId: sub,
    email,
    emailVerified: true,
    name: safeName,
    avatarUrl: typeof payload.picture === "string" ? payload.picture.trim() : ""
  };
}

module.exports = {
  getConfiguredGoogleClientId,
  verifyGoogleIdToken,
  setGoogleTokenVerifierForTests
};
