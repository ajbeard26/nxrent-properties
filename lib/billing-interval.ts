/** NXRENT platform plan billing interval: month | year. */

export type BillingInterval = "month" | "year";

/** Annual list price is 20% off monthly × 12 (matches public pricing toggle). */
const ANNUAL_BILLING_DISCOUNT = 0.2;

export function normalizeBillingInterval(raw: unknown): BillingInterval {
  const s = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (s === "year" || s === "yearly" || s === "annual" || s === "annually") return "year";
  return "month";
}

/** Convert a discounted monthly USD amount into the charge for the chosen interval. */
export function amountForBillingInterval(monthlyUsd: number, interval: BillingInterval): number {
  const m = Math.max(0, monthlyUsd);
  if (interval === "year") {
    return Math.round(m * 12 * (1 - ANNUAL_BILLING_DISCOUNT) * 100) / 100;
  }
  return Math.round(m * 100) / 100;
}
