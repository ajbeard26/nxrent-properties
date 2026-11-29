/**
 * Multi-instance-safe rate limiter backed by PostgreSQL.
 *
 * Uses a single atomic UPSERT per call — no separate read step, no race
 * conditions in multi-process or multi-region deployments.
 *
 * The `rate_limit_bucket` table is created automatically on first use via
 * CREATE TABLE IF NOT EXISTS, so no migration is required.
 *
 * Stale rows (expired buckets) are pruned opportunistically: a periodic
 * DELETE runs at most once per process every 10 minutes so the table stays
 * small without a dedicated cron job.
 */

import { Pool } from "pg";

// ---------------------------------------------------------------------------
// Connection pool — reuse the existing DATABASE_URL connection string.
// ---------------------------------------------------------------------------
let pool: Pool | null = null;
let tableReady = false;
let lastCleanup = 0;

function getPool(): Pool {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is not set");
    pool = new Pool({ connectionString, max: 3 });
  }
  return pool;
}

// ---------------------------------------------------------------------------
// One-time table bootstrap (idempotent DDL).
// ---------------------------------------------------------------------------
async function ensureTable(): Promise<void> {
  if (tableReady) return;
  const p = getPool();
  await p.query(`
    CREATE TABLE IF NOT EXISTS rate_limit_bucket (
      key       TEXT        PRIMARY KEY,
      count     INTEGER     NOT NULL DEFAULT 0,
      reset_at  TIMESTAMPTZ NOT NULL
    )
  `);
  tableReady = true;
}

// ---------------------------------------------------------------------------
// Opportunistic cleanup of expired rows (once per process per 10 min).
// ---------------------------------------------------------------------------
function maybeCleanup(): void {
  const now = Date.now();
  if (now - lastCleanup < 10 * 60 * 1000) return;
  lastCleanup = now;
  getPool()
    .query("DELETE FROM rate_limit_bucket WHERE reset_at < NOW()")
    .catch(() => {});
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Returns true if the request should be blocked (limit exceeded).
 *
 * @param key      Unique bucket identifier, e.g. `login:${ip}`
 * @param limit    Max requests allowed in the window
 * @param windowMs Window duration in milliseconds
 */
export async function isRateLimited(
  key: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  try {
    await ensureTable();
    maybeCleanup();

    const p = getPool();

    // Single atomic statement:
    // • If the row doesn't exist → insert (count=1, fresh window).
    // • If the row exists but reset_at has passed → reset to 1.
    // • Otherwise → increment count.
    // Returns the current count after the operation.
    const result = await p.query<{ count: number; reset_at: Date }>(
      `
      INSERT INTO rate_limit_bucket (key, count, reset_at)
      VALUES ($1, 1, NOW() + ($2 * INTERVAL '1 millisecond'))
      ON CONFLICT (key) DO UPDATE SET
        count    = CASE
                     WHEN rate_limit_bucket.reset_at < NOW() THEN 1
                     ELSE rate_limit_bucket.count + 1
                   END,
        reset_at = CASE
                     WHEN rate_limit_bucket.reset_at < NOW()
                       THEN NOW() + ($2 * INTERVAL '1 millisecond')
                     ELSE rate_limit_bucket.reset_at
                   END
      RETURNING count
      `,
      [key, windowMs],
    );

    const count = result.rows[0]?.count ?? 1;
    return count > limit;
  } catch (err) {
    console.error("[rate-limit] DB error, failing closed:", err instanceof Error ? err.message : "unknown");
    return true;
  }
}

/** True when a previous `saturateRateLimit` (or a full window) is still active. Does not increment. */
export async function isRateLimitHot(key: string, limit = 0): Promise<boolean> {
  try {
    await ensureTable();
    const result = await getPool().query<{ count: number; reset_at: Date }>(
      `SELECT count, reset_at FROM rate_limit_bucket WHERE key = $1`,
      [key],
    );
    const row = result.rows[0];
    if (!row) return false;
    if (new Date(row.reset_at).getTime() <= Date.now()) return false;
    return row.count > limit;
  } catch (err) {
    console.error("[rate-limit] DB error, failing closed:", err instanceof Error ? err.message : "unknown");
    return true;
  }
}

/** Hold a key over its limit until the window ends. Used for domains SMTP already refused. */
export async function saturateRateLimit(key: string, windowMs: number): Promise<void> {
  try {
    await ensureTable();
    await getPool().query(
      `
      INSERT INTO rate_limit_bucket (key, count, reset_at)
      VALUES ($1, 1000000, NOW() + ($2 * INTERVAL '1 millisecond'))
      ON CONFLICT (key) DO UPDATE SET
        count = 1000000,
        reset_at = NOW() + ($2 * INTERVAL '1 millisecond')
      `,
      [key, windowMs],
    );
  } catch (err) {
    console.error("[rate-limit] could not store block:", err instanceof Error ? err.message : "unknown");
  }
}
