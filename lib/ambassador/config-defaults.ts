export type AmbassadorProgramConfig = {
  minimumPayoutCents: number;
  commissionHoldDays: number;
  payoutProcessingDay: number;
  commissionRateBps: number;
  commissionDurationMonths: number;
  achFeeCents: number;
  checkFeeCents: number;
  requireTaxDocsBeforePayout: boolean;
  payoutDetailChangeHoldHours: number;
};

export const DEFAULT_AMBASSADOR_CONFIG: AmbassadorProgramConfig = {
  minimumPayoutCents: 2500,
  commissionHoldDays: 30,
  payoutProcessingDay: 15,
  commissionRateBps: 1000,
  commissionDurationMonths: 12,
  achFeeCents: 0,
  checkFeeCents: 0,
  requireTaxDocsBeforePayout: true,
  payoutDetailChangeHoldHours: 72,
};

function clampInt(value: unknown, fallback: number, min: number, max: number) {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

export function normalizeAmbassadorConfig(raw: unknown): AmbassadorProgramConfig {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    minimumPayoutCents: clampInt(o.minimumPayoutCents, DEFAULT_AMBASSADOR_CONFIG.minimumPayoutCents, 0, 1_000_000_00),
    commissionHoldDays: clampInt(o.commissionHoldDays, DEFAULT_AMBASSADOR_CONFIG.commissionHoldDays, 0, 365),
    payoutProcessingDay: clampInt(o.payoutProcessingDay, DEFAULT_AMBASSADOR_CONFIG.payoutProcessingDay, 1, 28),
    commissionRateBps: clampInt(o.commissionRateBps, DEFAULT_AMBASSADOR_CONFIG.commissionRateBps, 0, 10_000),
    commissionDurationMonths: clampInt(
      o.commissionDurationMonths,
      DEFAULT_AMBASSADOR_CONFIG.commissionDurationMonths,
      1,
      60,
    ),
    achFeeCents: clampInt(o.achFeeCents, DEFAULT_AMBASSADOR_CONFIG.achFeeCents, 0, 50_00),
    checkFeeCents: clampInt(o.checkFeeCents, DEFAULT_AMBASSADOR_CONFIG.checkFeeCents, 0, 50_00),
    requireTaxDocsBeforePayout:
      typeof o.requireTaxDocsBeforePayout === "boolean"
        ? o.requireTaxDocsBeforePayout
        : DEFAULT_AMBASSADOR_CONFIG.requireTaxDocsBeforePayout,
    payoutDetailChangeHoldHours: clampInt(
      o.payoutDetailChangeHoldHours,
      DEFAULT_AMBASSADOR_CONFIG.payoutDetailChangeHoldHours,
      0,
      720,
    ),
  };
}

export function nextAmbassadorPayoutDate(from: Date, processingDay: number): Date {
  const y = from.getUTCFullYear();
  const m = from.getUTCMonth();
  const day = Math.min(28, Math.max(1, processingDay));
  let candidate = new Date(Date.UTC(y, m, day, 12, 0, 0));
  if (candidate.getTime() <= from.getTime()) {
    candidate = new Date(Date.UTC(y, m + 1, day, 12, 0, 0));
  }
  return candidate;
}
