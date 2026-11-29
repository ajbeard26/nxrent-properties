/** Ledger-safe cron result shaping. No database imports. */

export function safeCronError(error: unknown): string {
  const message =
    error instanceof Error ? error.message : typeof error === "string" && error.trim() ? error : "Cron job failed";
  return message
    .replace(/sk_(live|test)_[A-Za-z0-9]+/g, "[redacted]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .slice(0, 500);
}

/** Keep ledger rows free of customer payloads, tokens, and nested records. */
export function summarizeCronResult(result: unknown): Record<string, string | number | boolean> {
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    return { summary: "completed" };
  }
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(result as Record<string, unknown>)) {
    if (typeof value === "number" && Number.isFinite(value)) out[key] = value;
    else if (typeof value === "boolean") out[key] = value;
    else if (key === "error" && typeof value === "string") out[key] = safeCronError(value);
    else if (typeof value === "string" && value.length <= 180 && !/secret|token|bearer|sk_/i.test(value)) {
      out[key] = value.slice(0, 180);
    } else if (Array.isArray(value)) out[key] = value.length;
  }
  if (Object.keys(out).length === 0) out.summary = "completed";
  return out;
}
