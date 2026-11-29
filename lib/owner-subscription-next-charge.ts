import { OWNER_BILLING_TRIAL_DAYS } from "@/lib/referral-constants";

/**
 * NXRENT owner plan: 7-day trial, then the full monthly price on that
 * trial-end anniversary (same calendar day each month). No proration.
 *
 * Charge / due anchors are midnight America/New_York on the renewal calendar day.
 * A payment hold still waits until Stripe's current_period_end when that instant
 * is later the same day.
 */

export const OWNER_BILLING_TIMEZONE = "America/New_York";

type EtParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function etParts(from: Date): EtParts {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: OWNER_BILLING_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const map = Object.fromEntries(
    fmt
      .formatToParts(from)
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute),
    second: Number(map.second),
  };
}

/** Offset (ms) of `timeZone` at `date`: wallClockAsUtc - instant. */
function timeZoneOffsetMs(date: Date, timeZone: string): number {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const map = Object.fromEntries(
    fmt
      .formatToParts(date)
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  const asUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(map.hour),
    Number(map.minute),
    Number(map.second),
  );
  return asUtc - date.getTime();
}

/** Wall-clock Y-M-D H:M:S in `timeZone` → UTC Date. */
function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string,
): Date {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, second);
  const offset1 = timeZoneOffsetMs(new Date(utcGuess), timeZone);
  const first = utcGuess - offset1;
  const offset2 = timeZoneOffsetMs(new Date(first), timeZone);
  return new Date(Date.UTC(year, month - 1, day, hour, minute, second) - offset2);
}

function billingDayStartFromParts(year: number, month: number, day: number): Date {
  return zonedTimeToUtc(year, month, day, 0, 0, 0, OWNER_BILLING_TIMEZONE);
}

/** Midnight America/New_York on the ET calendar day of `from`. */
export function billingDayStart(from: Date): Date {
  const { year, month, day } = etParts(from);
  return billingDayStartFromParts(year, month, day);
}

/** Add whole calendar months in ET, keeping the day of month (clamped to month length). */
export function addBillingMonths(from: Date, months: number): Date {
  const start = billingDayStart(from);
  const { year, month, day } = etParts(start);
  const totalMonths = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIndex = ((totalMonths % 12) + 12) % 12;
  const targetMonth = targetMonthIndex + 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  return billingDayStartFromParts(targetYear, targetMonth, Math.min(day, lastDay));
}

/** Shift a billing date by whole calendar days (midnight ET). */
export function addBillingDays(anchor: Date, days: number): Date {
  const start = billingDayStart(anchor);
  const { year, month, day } = etParts(start);
  const utcCursor = Date.UTC(year, month - 1, day + days, 12, 0, 0);
  const d = new Date(utcCursor);
  return billingDayStartFromParts(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** First charge moment: signup/trial start day (midnight ET) + the configured trial length. */
export function ownerBillingTrialEndsAt(createdAt: Date, trialStartedAt?: Date | null): Date {
  return addBillingDays(billingDayStart(trialStartedAt ?? createdAt), OWNER_BILLING_TRIAL_DAYS);
}

export function isOwnerWithinBillingTrial(
  createdAt: Date,
  now: Date = new Date(),
  trialStartedAt?: Date | null,
): boolean {
  return now < ownerBillingTrialEndsAt(createdAt, trialStartedAt);
}

export function nextBillingAnniversaryOnOrAfter(seed: Date, now: Date): Date {
  let cursor = billingDayStart(seed);
  while (cursor.getTime() < now.getTime()) {
    cursor = addBillingMonths(cursor, 1);
  }
  return cursor;
}

function nextBillingAnniversaryStrictlyAfter(seed: Date, now: Date): Date {
  let cursor = billingDayStart(seed);
  while (cursor.getTime() <= now.getTime()) {
    cursor = addBillingMonths(cursor, 1);
  }
  return cursor;
}

export type OwnerSubscriptionChargeInput = {
  createdAt: Date;
  trialStartedAt?: Date | null;
  ownerSubscriptionNextChargeAt: Date | null;
};

export function alignStoredOwnerBillingAnchor(stored: Date, _createdAt?: Date): Date {
  return billingDayStart(stored);
}

/** Stored next charge, or trial end if none is set (may be in the past if unpaid). */
export function resolveOwnerBillingDueAt(
  input: OwnerSubscriptionChargeInput,
  _now: Date = new Date(),
): { at: Date; isEstimated: boolean } {
  if (input.ownerSubscriptionNextChargeAt) {
    return { at: billingDayStart(input.ownerSubscriptionNextChargeAt), isEstimated: false };
  }
  return { at: ownerBillingTrialEndsAt(input.createdAt, input.trialStartedAt), isEstimated: true };
}

/** Next bill for UI. When overdue, the next trial-end anniversary after today. */
export function resolveOwnerNextSubscriptionCharge(
  input: OwnerSubscriptionChargeInput,
  now: Date = new Date(),
): { at: Date; isEstimated: boolean } {
  const due = resolveOwnerBillingDueAt(input, now);
  if (now.getTime() >= due.at.getTime()) {
    return {
      at: nextBillingAnniversaryStrictlyAfter(
        ownerBillingTrialEndsAt(input.createdAt, input.trialStartedAt),
        now,
      ),
      isEstimated: due.isEstimated,
    };
  }
  return due;
}

/**
 * Admin directory / profile next bill.
 * Live Stripe active/trialing subscriptions use Stripe current_period_end
 * (Dynasty-style “Stripe” next bill). Otherwise falls back to stored anchor.
 */
export function resolveOwnerAdminNextBill(
  input: OwnerSubscriptionChargeInput & {
    stripeSubscriptionId?: string | null;
    stripeSubscriptionStatus?: string | null;
    stripeCurrentPeriodEnd?: Date | string | null;
  },
  now: Date = new Date(),
): { at: Date; isEstimated: boolean; source: "stripe" | "stored" | "estimated" } {
  const status = input.stripeSubscriptionStatus?.trim().toLowerCase() ?? "";
  const periodEndRaw = input.stripeCurrentPeriodEnd;
  const periodEnd =
    periodEndRaw == null
      ? null
      : periodEndRaw instanceof Date
        ? periodEndRaw
        : new Date(periodEndRaw);
  const liveStripe =
    (status === "active" || status === "trialing") &&
    Boolean(input.stripeSubscriptionId?.trim()) &&
    periodEnd != null &&
    !Number.isNaN(periodEnd.getTime()) &&
    periodEnd.getTime() > now.getTime();

  if (liveStripe && periodEnd) {
    return { at: billingDayStart(periodEnd), isEstimated: false, source: "stripe" };
  }

  const next = resolveOwnerNextSubscriptionCharge(input, now);
  return {
    at: next.at,
    isEstimated: next.isEstimated,
    source: next.isEstimated ? "estimated" : "stored",
  };
}

export function advanceOwnerSubscriptionAfterPayment(
  lastPaidDueAt: Date,
  months = 1,
): Date {
  return addBillingMonths(lastPaidDueAt, Math.max(1, Math.floor(months)));
}

/**
 * Prefer Stripe's period end when it matches the expected next anniversary
 * (± a few days for monthly, wider for yearly). If Stripe jumped an extra
 * cycle, clamp to the local interval advance so a successful charge cannot
 * skip a billing period.
 */
export function resolveOwnerNextChargeAfterStripePayment(
  stripeChargeAnchor: Date | null,
  lastPaidDueAt: Date | null,
  opts?: { paidAt?: Date | null; intervalMonths?: number },
): Date | null {
  const months = Math.max(1, Math.floor(opts?.intervalMonths ?? 1));
  // Catch-up payments can happen days after the missed renewal. Keep the next
  // charge tied to the missed due date when we know it.
  const paidSeed = lastPaidDueAt
    ? billingDayStart(lastPaidDueAt)
    : opts?.paidAt
      ? billingDayStart(opts.paidAt)
      : null;
  const expectedFromPayment = paidSeed
    ? advanceOwnerSubscriptionAfterPayment(paidSeed, months)
    : null;

  if (stripeChargeAnchor) {
    const stripeNext = billingDayStart(stripeChargeAnchor);
    if (!expectedFromPayment) return stripeNext;

    const driftMs = Math.abs(stripeNext.getTime() - expectedFromPayment.getTime());
    // Monthly: ~5 days. Yearly: ~40 days (timezone / Stripe period_end skew).
    const driftAllowanceMs = (months >= 12 ? 40 : 5) * 24 * 60 * 60 * 1000;
    if (driftMs <= driftAllowanceMs) return stripeNext;
    // Stripe jumped ahead more than one cycle → keep the local interval advance.
    if (stripeNext.getTime() > expectedFromPayment.getTime() + driftAllowanceMs) {
      return expectedFromPayment;
    }
    return stripeNext;
  }

  return expectedFromPayment;
}

export function resolveStripeOwnerChargeAnchor(
  periodStart: Date | null,
  periodEnd: Date | null,
  stripeStatus: string | null | undefined,
  existingAnchor: Date | null,
): Date | null {
  const status = stripeStatus?.trim().toLowerCase() ?? "";
  if ((status === "active" || status === "trialing") && periodEnd) {
    return billingDayStart(periodEnd);
  }
  if ((status === "past_due" || status === "unpaid") && periodStart) {
    const due = billingDayStart(periodStart);
    if (existingAnchor) {
      const existing = billingDayStart(existingAnchor);
      if (existing.getTime() < due.getTime()) return existing;
    }
    return due;
  }
  if (periodEnd) return billingDayStart(periodEnd);
  return existingAnchor ? billingDayStart(existingAnchor) : null;
}

/** True when `at` is within a few minutes of midnight America/New_York. */
export function isOwnerBillingMidnightEt(at: Date, skewMs = 3 * 60 * 1000): boolean {
  const start = billingDayStart(at);
  return Math.abs(at.getTime() - start.getTime()) <= skewMs;
}
