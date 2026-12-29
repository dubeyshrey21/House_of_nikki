const buckets = new Map();
const MAX_BUCKETS = 10000;

/**
 * Process-local limiter for small single-instance deployments.
 * Use a shared store (for example Redis) when running multiple backend instances.
 */
const rateLimiter = ({
  windowMs = 15 * 60 * 1000,
  max = 10,
  message = "Too many requests. Please try again later.",
  keyGenerator
} = {}) => {
  const window = Math.max(1000, Number(windowMs) || 900000);
  const limit = Math.max(1, Number(max) || 10);

  return (req, res, next) => {
    const now = Date.now();
    const key = typeof keyGenerator === "function"
      ? String(keyGenerator(req))
      : `${req.baseUrl}${req.path}:${req.ip || req.socket?.remoteAddress || "unknown"}`;
    let entry = buckets.get(key);

    if (!entry || now >= entry.resetAt) {
      if (buckets.size >= MAX_BUCKETS) {
        for (const [bucketKey, bucket] of buckets) {
          if (now >= bucket.resetAt) buckets.delete(bucketKey);
        }
        if (buckets.size >= MAX_BUCKETS) buckets.delete(buckets.keys().next().value);
      }
      entry = { count: 0, resetAt: now + window };
      buckets.set(key, entry);
    }

    entry.count += 1;
    res.setHeader("RateLimit-Limit", String(limit));
    res.setHeader("RateLimit-Remaining", String(Math.max(0, limit - entry.count)));
    res.setHeader("RateLimit-Reset", String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > limit) {
      res.setHeader("Retry-After", String(Math.max(1, Math.ceil((entry.resetAt - now) / 1000))));
      return res.status(429).json({ success: false, message });
    }
    return next();
  };
};

module.exports = { rateLimiter };
