/**
 * Parses comma-separated frontend origins from CLIENT_URL into canonical origins
 * without trailing slashes so Express CORS and Socket.io share identical origin rules.
 */
function parseAllowedOrigins(clientUrlRaw) {
  const raw = String(clientUrlRaw || "http://localhost:5173").trim();
  const origins = raw
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);

  return origins.length > 0 ? origins : ["http://localhost:5173"];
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

    const normalized = String(origin).trim().replace(/\/+$/, "");
    if (allowedSet.has(normalized)) {
      return callback(null, true);
    }

    const err = new Error(`Origin ${normalized} is not allowed by CORS configuration.`);
    err.status = 403;
    return callback(err, false);
  };
}

module.exports = {
  parseAllowedOrigins,
  buildCorsOriginOption
};
