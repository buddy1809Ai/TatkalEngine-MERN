/**
 * Pure benchmark latency & outcome calculation helpers (no fabricated samples).
 */

/**
 * Computes nearest-rank percentile on a sorted ascending array of finite numbers.
 * Returns null if samples is empty.
 */
function calculatePercentile(sortedAsc, p) {
  if (!Array.isArray(sortedAsc) || sortedAsc.length === 0) {
    return null;
  }
  const index = Math.min(
    sortedAsc.length - 1,
    Math.max(0, Math.ceil((p / 100) * sortedAsc.length) - 1)
  );
  return Number(sortedAsc[index].toFixed(2));
}

function calculateBenchmarkMetrics(samples = [], totalElapsedMs = 0) {
  const validLatencies = samples
    .map((s) => Number(s.latencyMs))
    .filter((v) => Number.isFinite(v) && v >= 0)
    .sort((a, b) => a - b);

  const totalRequests = samples.length;
  const successCount = samples.filter((s) => s.outcome === "SUCCESS").length;
  const conflictCount = samples.filter((s) => s.outcome === "CONFLICT").length;
  const rateLimitedCount = samples.filter((s) => s.outcome === "RATE_LIMITED").length;
  const errorCount = samples.filter((s) => s.outcome === "ERROR").length;

  const elapsedSeconds = totalElapsedMs > 0 ? totalElapsedMs / 1000 : 0;
  const requestsPerSecond =
    totalRequests > 0 && elapsedSeconds > 0
      ? Number((totalRequests / elapsedSeconds).toFixed(2))
      : 0;

  const avgLatencyMs =
    validLatencies.length > 0
      ? Number((validLatencies.reduce((sum, v) => sum + v, 0) / validLatencies.length).toFixed(2))
      : null;

  if (validLatencies.length === 0) {
    return {
      totalRequests,
      successCount,
      conflictCount,
      rateLimitedCount,
      errorCount,
      duplicateBookingCount: Math.max(0, successCount - 1),
      insufficientSamples: true,
      note: "No completed request samples available to compute latency percentiles.",
      avgLatencyMs: null,
      p50Ms: null,
      p95Ms: null,
      p99Ms: null,
      minLatencyMs: null,
      maxLatencyMs: null,
      totalElapsedMs: Number(totalElapsedMs.toFixed(2)),
      requestsPerSecond
    };
  }

  return {
    totalRequests,
    successCount,
    conflictCount,
    rateLimitedCount,
    errorCount,
    duplicateBookingCount: Math.max(0, successCount - 1),
    insufficientSamples: false,
    note: null,
    avgLatencyMs,
    p50Ms: calculatePercentile(validLatencies, 50),
    p95Ms: calculatePercentile(validLatencies, 95),
    p99Ms: calculatePercentile(validLatencies, 99),
    minLatencyMs: Number(validLatencies[0].toFixed(2)),
    maxLatencyMs: Number(validLatencies[validLatencies.length - 1].toFixed(2)),
    totalElapsedMs: Number(totalElapsedMs.toFixed(2)),
    requestsPerSecond
  };
}

module.exports = {
  calculatePercentile,
  calculateBenchmarkMetrics
};
