import crypto from "node:crypto";

/** Idempotent commission key (append-only ledger). */
export function commissionFingerprint(parts: string[]): string {
  return crypto.createHash("sha256").update(parts.join("|"), "utf8").digest("hex").slice(0, 48);
}

/** Partner status gate for Partner Center + partner APIs. */
const ACTIVE_PARTNER_STATUSES = new Set(["APPROVED", "ACTIVE"]);

export function isAmbassadorPartnerStatus(status: string): boolean {
  return ACTIVE_PARTNER_STATUSES.has(status);
}

/**
 * IDOR guard: partner resources must belong to the session profile.
 * Partner APIs must never accept a foreign profileId from the client.
 */
export function isOwnAmbassadorResource(
  sessionProfileId: string | null | undefined,
  resourceProfileId: string | null | undefined,
): boolean {
  if (!sessionProfileId || !resourceProfileId) return false;
  return sessionProfileId === resourceProfileId;
}

/** Carry-forward rule: balance below minimum stays available until next cycle. */
export function meetsAmbassadorMinimumPayout(
  availableCents: number,
  minimumPayoutCents: number,
): boolean {
  return availableCents >= minimumPayoutCents;
}

/** Tax gate for payout release (status only — never needs raw TIN). */
export function ambassadorW9AllowsPayout(
  w9Status: string | null | undefined,
  requireTaxDocsBeforePayout: boolean,
): boolean {
  if (!requireTaxDocsBeforePayout) return true;
  return w9Status === "APPROVED";
}

/** Compute availableAt for a newly earned commission under the hold window. */
export function commissionAvailableAt(from: Date, holdDays: number): Date {
  return new Date(from.getTime() + Math.max(0, holdDays) * 24 * 60 * 60 * 1000);
}

/** Whether a pending commission should promote to AVAILABLE. */
export function shouldPromoteHeldCommission(
  availableAt: Date | null | undefined,
  now: Date,
): boolean {
  if (!availableAt) return false;
  return availableAt.getTime() <= now.getTime();
}
