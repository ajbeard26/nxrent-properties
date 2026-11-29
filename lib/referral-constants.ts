export const REFERRAL_SIGNUP_DISCOUNT = 10;
export const REFERRAL_MAX_FREE_MONTHS_PER_YEAR = 6;
/** NXRENT workspace subscription: no plan renewal charge until this many days after owner signup. */
export const OWNER_BILLING_TRIAL_DAYS = 7;
export const PLAN_PRICES = {
  SOLO: 33,
  GROWTH: 66,
  SCALE: 99,
} as const;

export function getReferralWindow(date = new Date()) {
  const start = new Date(date.getFullYear(), 0, 1);
  const end = new Date(date.getFullYear() + 1, 0, 1);
  return { start, end };
}

export function createReceiptCode() {
  return `RCPT-${crypto.randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase()}`;
}
