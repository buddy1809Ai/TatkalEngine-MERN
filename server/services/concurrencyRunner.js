const http = require("node:http");
const https = require("node:https");
const { calculateBenchmarkMetrics } = require("../utils/benchmarkMetrics");

const BUCKET_DEFS = [
  { label: "<5ms", min: 0, max: 5 },
  { label: "5-15ms", min: 5, max: 15 },
  { label: "15-30ms", min: 15, max: 30 },
  { label: "30-60ms", min: 30, max: 60 },
  { label: "60ms+", min: 60, max: Number.POSITIVE_INFINITY }
];

function buildLatencyBuckets(samples) {
  return BUCKET_DEFS.map((b) => ({
    bucket: b.label,
    count: samples.filter((s) => s.latencyMs >= b.min && s.latencyMs < b.max).length
  }));
}

/**
 * Executes a single JSON POST request using Node's native http/https module with a reusable keepAlive agent.
 */
function postHoldHttp({
  baseUrl,
  agent,
  targetType = "RAILWAY",
  dropSlug = null,
  showId = null,
  unitId,
  passenger,
  token,
  labRunId
}) {
  return new Promise((resolve) => {
    const isMovie = String(targetType || "").toUpperCase() === "MOVIE" && showId;
    const apiPath = isMovie ? `/api/movies/shows/${showId}/hold` : "/api/bookings/hold";
    const target = new URL(apiPath, baseUrl);
    const isHttps = target.protocol === "https:";
    const transport = isHttps ? https : http;
    const unitIdStr = String(unitId);

    const payload = JSON.stringify(
      isMovie
        ? { seatIds: [unitIdStr] }
        : {
            dropSlug,
            unitIds: [unitIdStr],
            passengers: [passenger]
          }
    );

    const startNs = performance.now();

    const req = transport.request(
      {
        hostname: target.hostname,
        port: target.port || (isHttps ? 443 : 80),
        path: `${target.pathname}${target.search}`,
        method: "POST",
        agent,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
          Authorization: `Bearer ${token}`,
          ...(labRunId ? { "X-Lab-Run-Id": labRunId } : {})
        }
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const latencyMs = Number((performance.now() - startNs).toFixed(2));
          const rawBody = Buffer.concat(chunks).toString("utf8");
          let parsed = null;
          try {
            parsed = JSON.parse(rawBody);
          } catch {
            parsed = null;
          }

          let outcome = "ERROR";
          if (res.statusCode === 201 || res.statusCode === 200) {
            outcome = "SUCCESS";
          } else if (res.statusCode === 409) {
            outcome = "CONFLICT";
          } else if (res.statusCode === 429) {
            outcome = "RATE_LIMITED";
          }

          resolve({
            unitId: unitIdStr,
            statusCode: res.statusCode,
            outcome,
            latencyMs,
            holdToken: parsed?.holdToken || null,
            code: parsed?.code || null
          });
        });
      }
    );

    req.setTimeout(15_000, () => {
      req.destroy(new Error("Request timed out"));
    });

    req.on("error", (err) => {
      const latencyMs = Number((performance.now() - startNs).toFixed(2));
      resolve({
        unitId: unitIdStr,
        statusCode: 0,
        outcome: "ERROR",
        latencyMs,
        holdToken: null,
        code: "NETWORK_ERROR",
        errorMessage: err.message
      });
    });

    req.write(payload);
    req.end();
  });
}

/**
 * Bounded worker-pool concurrency storm executing real HTTP requests against
 * either Railway (/api/bookings/hold) or Movie (/api/movies/shows/:showId/hold).
 */
async function runHttpHoldStorm({
  baseUrl,
  targetType = "RAILWAY",
  dropSlug = null,
  showId = null,
  unitId = null,
  unitIds = null,
  requestCount,
  concurrency = 25,
  identities = [],
  labRunId = null,
  onProgress = null
}) {
  if (!Array.isArray(identities) || identities.length === 0) {
    throw new Error("At least one authenticated contender identity is required.");
  }

  const targetIds =
    Array.isArray(unitIds) && unitIds.length > 0
      ? unitIds.map((id) => String(id))
      : unitId
      ? [String(unitId)]
      : [];

  if (targetIds.length === 0) {
    throw new Error("At least one target unitId or seatId is required for HTTP hold storm.");
  }

  const effectiveConcurrency = Math.min(requestCount, Math.max(1, Math.min(60, concurrency)));
  const isHttps = baseUrl.startsWith("https:");
  const AgentClass = isHttps ? https.Agent : http.Agent;
  const agent = new AgentClass({
    keepAlive: true,
    maxSockets: effectiveConcurrency,
    maxFreeSockets: effectiveConcurrency
  });

  const results = new Array(requestCount);
  let cursor = 0;
  let completed = 0;
  const stormStartMs = performance.now();

  async function worker() {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= requestCount) break;

      const identity = identities[idx % identities.length];
      const assignedUnitId = targetIds[idx % targetIds.length];
      const res = await postHoldHttp({
        baseUrl,
        agent,
        targetType,
        dropSlug,
        showId,
        unitId: assignedUnitId,
        passenger: {
          name: `Storm Contender #${idx + 1}`,
          age: 20 + (idx % 18),
          preference: "NA"
        },
        token: identity.token,
        labRunId
      });

      results[idx] = {
        ...res,
        contenderUserId: identity.userId,
        contenderLabel: identity.label
      };

      completed += 1;
      if (typeof onProgress === "function" && (completed % 10 === 0 || completed === requestCount)) {
        onProgress({ completed, total: requestCount });
      }
    }
  }

  try {
    await Promise.all(Array.from({ length: effectiveConcurrency }, () => worker()));
  } finally {
    agent.destroy();
  }

  const totalElapsedMs = performance.now() - stormStartMs;
  const metrics = calculateBenchmarkMetrics(results, totalElapsedMs);
  const winningResults = results.filter((r) => r && r.outcome === "SUCCESS" && r.holdToken);

  const winsByUnit = new Map();
  for (const w of winningResults) {
    winsByUnit.set(w.unitId, (winsByUnit.get(w.unitId) || 0) + 1);
  }
  let perUnitDuplicates = 0;
  for (const cnt of winsByUnit.values()) {
    if (cnt > 1) perUnitDuplicates += cnt - 1;
  }
  metrics.duplicateBookingCount = perUnitDuplicates;

  return {
    metrics,
    concurrencyUsed: effectiveConcurrency,
    targetUnitCount: targetIds.length,
    latencyBuckets: buildLatencyBuckets(results),
    winningHolds: winningResults.map((w) => ({
      unitId: w.unitId,
      holdToken: w.holdToken,
      userId: w.contenderUserId,
      contenderLabel: w.contenderLabel
    })),
    statusBreakdown: results.reduce((acc, r) => {
      const key = String(r.statusCode || "NET_ERR");
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {})
  };
}

module.exports = {
  runHttpHoldStorm,
  buildLatencyBuckets
};
