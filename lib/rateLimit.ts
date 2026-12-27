/**
 * Best-effort in-memory per-IP rate limit for the public demo API routes
 * (token minting, gateway, LLM proxy). Serverless instances each keep their
 * own counter, so this blunts casual abuse/quota-burning rather than being
 * a hard guarantee.
 */
const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimited(request: Request, key: string, limit: number, windowMs: number): boolean {
  const ip =
    (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";
  const bucketKey = `${key}:${ip}`;
  const now = Date.now();
  const bucket = buckets.get(bucketKey);
  if (!bucket || now >= bucket.resetAt) {
    buckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
    if (buckets.size > 10_000) {
      for (const [k, v] of buckets) if (now >= v.resetAt) buckets.delete(k);
    }
    return false;
  }
  bucket.count += 1;
  return bucket.count > limit;
}
