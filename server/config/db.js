const mongoose = require("mongoose");

let activeConnectionPromise = null;
let listenersBound = false;
let lastConnectionError = null;
let lastConnectedAt = null;

// Disable query buffering globally so disconnected operations fail fast with clear 503 responses
// instead of hanging for Mongoose's 10000ms buffering timeout.
mongoose.set("bufferCommands", false);

const READY_STATE_LABELS = {
  0: "disconnected",
  1: "connected",
  2: "connecting",
  3: "disconnecting"
};

const PLACEHOLDER_PATTERNS = [
  /<username>/i,
  /<password>/i,
  /<cluster-url>/i,
  /<dbname>/i,
  /replace-with/i,
  /your[-_]mongodb/i
];

/**
 * Validates MONGODB_URI format and rejects template placeholders without revealing secrets.
 */
function inspectMongoUri(uri = process.env.MONGODB_URI) {
  if (!uri || typeof uri !== "string" || !uri.trim()) {
    return {
      valid: false,
      code: "MONGODB_URI_MISSING",
      message: "MONGODB_URI is not configured in the environment."
    };
  }

  const trimmed = uri.trim();
  if (!/^mongodb(\+srv)?:\/\//i.test(trimmed)) {
    return {
      valid: false,
      code: "MONGODB_URI_INVALID_SCHEME",
      message: "MONGODB_URI must start with mongodb:// or mongodb+srv://."
    };
  }

  if (PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(trimmed))) {
    return {
      valid: false,
      code: "MONGODB_URI_PLACEHOLDER",
      message:
        "MONGODB_URI still contains template placeholders (<username>, <password>, or <cluster-url>). Configure a real MongoDB URI in root .env."
    };
  }

  // Catch user-supplied credentials/host left wrapped in <...> angle brackets (common copy/paste pitfall)
  try {
    const parsed = new URL(trimmed.replace(/^mongodb(\+srv)?:/i, "https:"));
    const rawUser = decodeURIComponent(parsed.username || "");
    const rawPass = decodeURIComponent(parsed.password || "");
    const rawHost = decodeURIComponent(parsed.hostname || "");
    if (/^<.+>$/.test(rawUser) || /^<.+>$/.test(rawPass) || /^<.+>$/.test(rawHost)) {
      return {
        valid: false,
        code: "MONGODB_URI_PLACEHOLDER",
        message:
          "MONGODB_URI appears to have angle brackets (<...>) wrapping your username, password, or host. Remove the '<' and '>' characters around real values."
      };
    }
  } catch {
    // Allow connection parser to handle custom replica-set multi-host MongoDB URIs natively
  }

  return { valid: true, code: "OK", message: "Configured" };
}

function bindConnectionListeners() {
  if (listenersBound) return;
  listenersBound = true;

  mongoose.connection.on("connected", () => {
    lastConnectionError = null;
    lastConnectedAt = new Date().toISOString();
  });

  mongoose.connection.on("error", (err) => {
    lastConnectionError = err?.code || err?.name || "CONNECTION_ERROR";
    console.error("[TatkalEngine MongoDB] Connection error:", err?.message || "Unknown error");
  });

  mongoose.connection.on("disconnected", () => {
    console.warn("[TatkalEngine MongoDB] Connection disconnected.");
  });
}

/**
 * Returns non-sensitive MongoDB connection status for health checks.
 * Never returns connection URIs, credentials, or hostnames.
 */
function getDatabaseStatus() {
  const readyState = mongoose.connection.readyState;
  const uriCheck = inspectMongoUri(process.env.MONGODB_URI);

  return {
    connected: readyState === 1,
    status: READY_STATE_LABELS[readyState] || "unknown",
    configured: uriCheck.valid,
    configIssue: uriCheck.valid ? null : uriCheck.code,
    lastConnectionError: readyState === 1 ? null : lastConnectionError,
    lastConnectedAt
  };
}

/**
 * Connects cleanly to MongoDB using Mongoose without duplicate connection attempts.
 */
async function connectDB(uri = process.env.MONGODB_URI) {
  const validation = inspectMongoUri(uri);
  if (!validation.valid) {
    const err = new Error(validation.message);
    err.code = validation.code;
    lastConnectionError = validation.code;
    throw err;
  }

  bindConnectionListeners();

  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (mongoose.connection.readyState === 2 && activeConnectionPromise) {
    return activeConnectionPromise;
  }

  activeConnectionPromise = mongoose
    .connect(uri.trim(), {
      maxPoolSize: Number(process.env.MONGO_MAX_POOL_SIZE || 20),
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 10000,
      bufferCommands: false
    })
    .then((conn) => {
      activeConnectionPromise = null;
      lastConnectionError = null;
      lastConnectedAt = new Date().toISOString();
      return conn.connection;
    })
    .catch((err) => {
      activeConnectionPromise = null;
      lastConnectionError = err?.code || err?.name || "CONNECTION_FAILED";
      const wrapped = new Error(`MongoDB connection failed: ${err.message}`);
      wrapped.code = err?.code || "MONGODB_CONNECTION_FAILED";
      wrapped.cause = err;
      throw wrapped;
    });

  return activeConnectionPromise;
}

/**
 * Verifies live database connectivity by running an admin ping.
 */
async function verifyDatabaseConnection() {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    throw new Error("MongoDB is not connected.");
  }
  await mongoose.connection.db.admin().ping();
  return true;
}

/**
 * Closes active Mongoose connection cleanly during shutdown or tests.
 */
async function disconnectDB() {
  activeConnectionPromise = null;
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

module.exports = {
  connectDB,
  disconnectDB,
  getDatabaseStatus,
  inspectMongoUri,
  verifyDatabaseConnection
};
