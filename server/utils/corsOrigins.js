/**
 * Resolves the configured frontend CORS origins string from standard environment keys.
 */
function resolveConfiguredClientUrls(explicitRaw = undefined) {
  if (explicitRaw !== undefined && explicitRaw !== null) {
    return explicitRaw;
  }
  return process.env.CLIENT_URL || process.env.FRONTEND_URL || process.env.CORS_ORIGIN || "";
}

function normalizeOriginEntry(entry) {
  const cleaned = String(entry || "")
    .trim()
    .replace(/^[\[\]'"]+|[\[\]'"]+$/g, "")
    .trim()
    .replace(/\/+$/, "");

  if (!cleaned) return "";
  if (cleaned === "*") return "*";

  if (/^https?:\/\//i.test(cleaned)) {
    try {
      return new URL(cleaned).origin;
    } catch {
      return cleaned;
    }
  }

  return cleaned;
}

/**
 * Parses comma/whitespace/semicolon-separated frontend origins into canonical origins
 * without quotes or trailing slashes so Express CORS and Socket.io share identical origin rules.
 */
function parseAllowedOrigins(clientUrlRaw) {
  const raw = String(resolveConfiguredClientUrls(clientUrlRaw) || "http://localhost:5173").trim();
  if (!raw) {
    return ["http://localhost:5173"];
  }

  let tokens = [];
  if (raw.startsWith("[") && raw.endsWith("]")) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        tokens = parsed;
      }
    } catch {
      tokens = raw.split(/[\s,;]+/);
    }
  } else {
    tokens = raw.split(/[\s,;]+/);
  }

  const origins = [...new Set(tokens.map(normalizeOriginEntry).filter(Boolean))];
  return origins.length > 0 ? origins : ["http://localhost:5173"];
}

function getCorsDiagnostics(clientUrlRaw) {
  const allowedOrigins = parseAllowedOrigins(clientUrlRaw);
  return {
    configuredOriginsCount: allowedOrigins.length,
    usingDefaultLocalhostOnly:
      allowedOrigins.length === 1 && allowedOrigins[0] === "http://localhost:5173"
  };
}

function buildCorsOriginOption(clientUrlRaw) {
  const allowedOrigins = parseAllowedOrigins(clientUrlRaw);
  if (allowedOrigins.includes("*")) {
    return "*";
  }

  const allowedSet = new Set(allowedOrigins);
  return function corsOriginValidator(origin, callback) {
    // Allow non-browser health probes / CLI tools / same-host requests without an Origin header
    if (!origin) {
      return callback(null, true);
    }

    const normalized = normalizeOriginEntry(origin);
    if (allowedSet.has(normalized)) {
      return callback(null, true);
    }

    if (process.env.NODE_ENV !== "test") {
      console.warn("[TatkalEngine CORS] Rejected browser origin:", normalized, "Allowed:", allowedOrigins);
    }
    const err = new Error(`Origin ${normalized} is not allowed by CORS configuration.`);
    err.status = 403;
    err.code = "CORS_ORIGIN_FORBIDDEN";
    return callback(err, false);
  };
}

module.exports = {
  resolveConfiguredClientUrls,
  parseAllowedOrigins,
  getCorsDiagnostics,
  buildCorsOriginOption
};
