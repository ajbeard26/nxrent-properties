import "server-only";

type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

const WINDOW_MS = 30 * 60 * 1000;

if (typeof setInterval !== "undefined") {
  setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt < now) buckets.delete(key);
    }
  }, 10 * 60 * 1000);
}

function keyForEmail(normalizedEmail: string) {
  return `pwfail:${normalizedEmail.trim().toLowerCase()}`;
}

/** Increment failed password attempts for this email; returns count in the current window. */
export function recordLoginPasswordFailure(normalizedEmail: string): number {
  const now = Date.now();
  const key = keyForEmail(normalizedEmail);
  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt < now) {
    bucket = { count: 0, resetAt: now + WINDOW_MS };
    buckets.set(key, bucket);
  }
  bucket.count += 1;
  return bucket.count;
}

export function resetLoginPasswordFailures(normalizedEmail: string) {
  buckets.delete(keyForEmail(normalizedEmail));
}
