import {
  isOwnerWithinBillingTrial,
  OWNER_BILLING_TIMEZONE,
  ownerBillingTrialEndsAt,
  resolveOwnerBillingDueAt,
} from "@/lib/owner-subscription-next-charge";
import { computeOwnerRenewalAmountUsd } from "@/lib/owner-subscription-renewal-amount";
import { calendarDaysUntilInZone, zonedParts } from "@/lib/zoned-time";

function sameBillingDay(a: Date, b: Date): boolean {
  const left = zonedParts(a, OWNER_BILLING_TIMEZONE);
  const right = zonedParts(b, OWNER_BILLING_TIMEZONE);
  return left.year === right.year && left.month === right.month && left.day === right.day;
}

type OwnerPlanDueNoticeInput = {
  createdAt: Date;
  ownerSubscriptionNextChargeAt: Date | null;
  referralCreditBalanceMonths: number;
  selectedPlan: unknown;
  foundingDiscountApplied: boolean;
  foundingDiscountPercent: number;
  referralDiscountAmount: number;
  stripeSubscriptionId?: string | null;
  stripeSubscriptionStatus?: string | null;
  workspaceStanding?: string | null;
};

export type OwnerPlanDueNotice = {
  dueAt: Date;
  daysUntil: number;
  amountUsd: number;
  isOverdue: boolean;
  /** Show banner / send reminders (within window, amount due, not on auto Stripe sub). */
  shouldNotify: boolean;
};

/**
 * NXRENT plan renewal notice for owners (banner, in-app, email cron).
 * Uses the actual unpaid due date, including Stripe subscribers.
 * `maxDaysBefore` — send when renewal is this many calendar days away or sooner (not overdue).
 */
export function resolveOwnerPlanDueNotice(
  input: OwnerPlanDueNoticeInput,
  now: Date = new Date(),
  maxDaysBefore = 1,
): OwnerPlanDueNotice | null {
  if (isOwnerWithinBillingTrial(input.createdAt, now)) return null;

  const amountUsd = computeOwnerRenewalAmountUsd(input, now);
  if (amountUsd <= 0) return null;

  const { at: dueAt } = resolveOwnerBillingDueAt(
    {
      createdAt: input.createdAt,
      ownerSubscriptionNextChargeAt: input.ownerSubscriptionNextChargeAt,
    },
    now,
  );

  const daysUntil = calendarDaysUntilInZone(dueAt, now, OWNER_BILLING_TIMEZONE);
  const standing = input.workspaceStanding ?? "ACTIVE";
  const isOverdue =
    daysUntil < 0 ||
    standing === "PAYMENT_REQUIRED" ||
    standing === "SUSPENDED";

  if (isOverdue) {
    return {
      dueAt,
      daysUntil,
      amountUsd,
      isOverdue: true,
      shouldNotify: true,
    };
  }

  // First post-trial due day is covered by the trial-ended email — do not also
  // send “plan renews today” the same morning (RUSH'D-style double notice).
  if (sameBillingDay(dueAt, ownerBillingTrialEndsAt(input.createdAt))) {
    return null;
  }

  if (daysUntil > maxDaysBefore) return null;

  return {
    dueAt,
    daysUntil,
    amountUsd,
    isOverdue: false,
    shouldNotify: true,
  };
}
