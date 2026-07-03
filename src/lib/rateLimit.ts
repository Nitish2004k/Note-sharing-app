/**
 * Very small in-memory rate limiter, keyed by "ip:token".
 *
 * NOTE: this only works within a single Node.js process. It resets on
 * restart and is NOT shared across multiple server instances. It's here as
 * a first line of defense on top of the per-share-link lockout that IS
 * persisted in the database (ShareLink.failedAttempts / lockedUntil).
 * For a real multi-instance deployment, swap this for a shared store like
 * Redis (e.g. Upstash Ratelimit) - see README "Brute-force prevention".
 */
const attempts = new Map<string, { count: number; resetAt: number }>();

const WINDOW_MS = 60 * 1000; // 1 minute window
const MAX_ATTEMPTS_PER_WINDOW = 10;

export function isRateLimited(key: string): boolean {
  const now = Date.now();
  const entry = attempts.get(key);

  if (!entry || entry.resetAt < now) {
    attempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }

  entry.count += 1;
  if (entry.count > MAX_ATTEMPTS_PER_WINDOW) {
    return true;
  }
  return false;
}

export function getClientIp(req: Request): string {
  const forwardedFor = req.headers.get("x-forwarded-for");
  if (forwardedFor) return forwardedFor.split(",")[0].trim();
  return "unknown";
}
