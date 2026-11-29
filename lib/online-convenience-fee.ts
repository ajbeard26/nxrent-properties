export type OnlineConvenienceFeeSettings = {
  enabled: boolean;
  /** Percent of balance due, e.g. 3.5 for 3.5%. */
  percent: number;
  /** Flat portion in cents, e.g. 30 for $0.30. */
  flatCents: number;
};

export const ONLINE_CONVENIENCE_FEE_LABEL = "Payment fee";

/** Balance due (after any invoice-side adjustments) → fee and card/checkout total. */
export function computeOnlineChargeBreakdown(
  balanceDue: number,
  settings: OnlineConvenienceFeeSettings,
): { baseSubtotal: number; fee: number; total: number } {
  const base = Math.max(0, Math.round(balanceDue * 100) / 100);
  if (!settings.enabled || base <= 0) {
    return { baseSubtotal: base, fee: 0, total: base };
  }
  const pct = Number.isFinite(settings.percent) ? Math.max(0, settings.percent) : 0;
  const flatCents = Number.isFinite(settings.flatCents) ? Math.max(0, Math.round(settings.flatCents)) : 0;
  const flatDollars = flatCents / 100;
  const feeUncapped = base * (pct / 100) + flatDollars;
  const fee = Math.round(feeUncapped * 100) / 100;
  const total = Math.round((base + fee) * 100) / 100;
  return { baseSubtotal: base, fee, total };
}

/** Flat cents added once per ACH payment (marketplace policy), on top of percent + flat convenience. */
export function applyAchPerPaymentSurchargeCents(
  breakdown: { baseSubtotal: number; fee: number; total: number },
  surchargeCents: number,
): { baseSubtotal: number; fee: number; total: number } {
  const cents = Math.max(0, Math.round(surchargeCents));
  if (cents <= 0) return breakdown;
  const add = cents / 100;
  const fee = Math.round((breakdown.fee + add) * 100) / 100;
  const total = Math.round((breakdown.baseSubtotal + fee) * 100) / 100;
  return { ...breakdown, fee, total };
}

export function buildOnlinePaymentNote(
  provider: "Stripe" | "Square",
  base: number,
  fee: number,
  suffix?: string,
): string {
  const parts = [`${provider} checkout`];
  if (fee > 0) {
    parts.push(`invoice balance $${base.toFixed(2)} + ${ONLINE_CONVENIENCE_FEE_LABEL.toLowerCase()} $${fee.toFixed(2)}`);
  } else {
    parts.push(`$${base.toFixed(2)}`);
  }
  if (suffix) parts.push(suffix);
  return parts.join(" · ");
}

export function normalizeConvenienceFeePercent(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 0) return 3.5;
  return Math.min(25, Math.round(n * 100) / 100);
}

export function normalizeConvenienceFeeFlatCents(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 0) return 30;
  return Math.min(9999, Math.round(n));
}

/** Salon owner convenience fee columns used for renter checkout (unified or split by card vs ACH). */
export type OwnerSalonConvenienceFeeRow = {
  onlineConvenienceFeeEnabled: boolean;
  onlineConvenienceFeePercent: number | null;
  onlineConvenienceFeeFlatCents: number | null;
  convenienceFeeSplitMode?: boolean | null;
  cardConvenienceFeeEnabled?: boolean | null;
  cardConvenienceFeePercent?: number | null;
  cardConvenienceFeeFlatCents?: number | null;
  achConvenienceFeeEnabled?: boolean | null;
  achConvenienceFeePercent?: number | null;
  achConvenienceFeeFlatCents?: number | null;
};

/** Owner-direct (or legacy collects) card vs ACH fee from salon settings. */
export function resolveOwnerSalonConvenienceFee(
  owner: OwnerSalonConvenienceFeeRow,
  method: "card" | "ach",
): OnlineConvenienceFeeSettings {
  if (!owner.onlineConvenienceFeeEnabled) {
    return { enabled: false, percent: 0, flatCents: 0 };
  }
  if (!owner.convenienceFeeSplitMode) {
    return {
      enabled: true,
      percent: owner.onlineConvenienceFeePercent ?? 3.5,
      flatCents: owner.onlineConvenienceFeeFlatCents ?? 30,
    };
  }
  if (method === "card") {
    return {
      enabled: Boolean(owner.cardConvenienceFeeEnabled ?? true),
      percent: owner.cardConvenienceFeePercent ?? owner.onlineConvenienceFeePercent ?? 3.5,
      flatCents: owner.cardConvenienceFeeFlatCents ?? owner.onlineConvenienceFeeFlatCents ?? 30,
    };
  }
  return {
    enabled: Boolean(owner.achConvenienceFeeEnabled),
    percent: owner.achConvenienceFeePercent ?? 0,
    flatCents: owner.achConvenienceFeeFlatCents ?? 0,
  };
}
