const DAY_MS = 24 * 60 * 60 * 1000;

/** A qualifying plan charge in this window covers the current monthly cycle. */
export const OWNER_PLAN_CYCLE_COVER_DAYS = 25;

export function recentPlanPaymentCoversCycle(
  lastPaidAt: Date | string | null | undefined,
  now = new Date(),
  coverDays = OWNER_PLAN_CYCLE_COVER_DAYS,
): boolean {
  if (!lastPaidAt) return false;
  const paid = lastPaidAt instanceof Date ? lastPaidAt : new Date(lastPaidAt);
  if (Number.isNaN(paid.getTime())) return false;
  return now.getTime() - paid.getTime() < coverDays * DAY_MS;
}

export function isLikelyDuplicatePlanPayment(opts: {
  laterPaidAt: Date | string;
  laterAmountCents: number;
  earlierPaidAt: Date | string;
  earlierAmountCents: number;
  laterPaymentIntentId?: string | null;
  earlierPaymentIntentId?: string | null;
  windowHours?: number;
}): boolean {
  if (opts.laterAmountCents !== opts.earlierAmountCents) return false;
  if (opts.laterAmountCents < 500) return false;
  const laterPi = opts.laterPaymentIntentId?.trim() || "";
  const earlierPi = opts.earlierPaymentIntentId?.trim() || "";
  if (laterPi && earlierPi && laterPi === earlierPi) return false;
  const later = new Date(opts.laterPaidAt).getTime();
  const earlier = new Date(opts.earlierPaidAt).getTime();
  if (!Number.isFinite(later) || !Number.isFinite(earlier) || later <= earlier) return false;
  const hours = opts.windowHours ?? 48;
  return later - earlier <= hours * 60 * 60 * 1000;
}
