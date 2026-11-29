import { timingSafeEqualString } from "@/lib/timing-safe-string";

type CronAuthResult =
  | { ok: true }
  | { ok: false; status: 401 | 403 | 501; error: string };

/**
 * Validates `Authorization: Bearer <secret>` for HTTP cron routes.
 * Secret: NXRENT_CRON_SECRET or CRON_SECRET.
 */
export function requireCronAuth(req: Request): CronAuthResult {
  const secret = process.env.NXRENT_CRON_SECRET || process.env.CRON_SECRET || "";
  if (!secret) return { ok: false, status: 501, error: "Cron secret is not configured" };

  const auth = req.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice("Bearer ".length).trim() : "";
  if (!token) return { ok: false, status: 401, error: "Missing Authorization bearer token" };
  if (!timingSafeEqualString(token, secret)) {
    return { ok: false, status: 403, error: "Invalid token" };
  }
  return { ok: true };
}
