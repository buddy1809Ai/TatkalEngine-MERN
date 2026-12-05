const { createHttpError } = require("../middleware/errorHandler");

/**
 * Lightweight single-instance sliding-window rate limiter keyed cleanly by authenticated userId.
 * Note: For single-Node deployments only; multi-instance horizontal scaling would require a shared store.
 */
function createSlidingWindowRateLimiter({
  maxRequests = null,
  windowMs = null
} = {}) {
  const buckets = new Map();

  const cleanup = setInterval(() => {
    const cutoff = Date.now() - Math.max(1000, Number(windowMs || process.env.BOOKING_RATE_LIMIT_WINDOW_MS || 10000));
    for (const [key, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        buckets.delete(key);
      } else {
        buckets.set(key, fresh);
      }
    }
  }, 60_000);
  if (typeof cleanup.unref === "function") cleanup.unref();

  return function slidingWindowRateLimiter(req, res, next) {
    const effectiveMax = Math.max(1, Number(maxRequests ?? process.env.BOOKING_RATE_LIMIT_MAX ?? 25));
    const effectiveWindowMs = Math.max(
      500,
      Number(windowMs ?? process.env.BOOKING_RATE_LIMIT_WINDOW_MS ?? 10000)
    );

    const key = req.user?.id ? `user:${req.user.id}` : `ip:${req.ip || "unknown"}`;
    const now = Date.now();
    const cutoff = now - effectiveWindowMs;

    const history = (buckets.get(key) || []).filter((ts) => ts > cutoff);

    if (history.length >= effectiveMax) {
      const retryAfterSec = Math.max(1, Math.ceil((history[0] + effectiveWindowMs - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSec));
      res.setHeader("X-RateLimit-Limit", String(effectiveMax));
      res.setHeader("X-RateLimit-Remaining", "0");
      return next(
        createHttpError(
          429,
          `Rate limit exceeded (${effectiveMax} requests per ${Math.round(effectiveWindowMs / 1000)}s). Retry after ${retryAfterSec}s.`,
          "RATE_LIMIT_EXCEEDED"
        )
      );
    }

    history.push(now);
    buckets.set(key, history);
    res.setHeader("X-RateLimit-Limit", String(effectiveMax));
    res.setHeader("X-RateLimit-Remaining", String(Math.max(0, effectiveMax - history.length)));
    return next();
  };
}

module.exports = {
  createSlidingWindowRateLimiter
};
