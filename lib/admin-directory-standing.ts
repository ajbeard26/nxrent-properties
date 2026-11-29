import {
  isOwnerEligibleForHoldEscalation,
  shouldPlaceOwnerOnBillingHold,
  type OwnerBillingEscalationInput,
} from "@/lib/owner-billing-escalation";
import {
  ownerBillingHoldThresholdAt,
  type OwnerBillingEscalationPolicy,
} from "@/lib/owner-billing-escalation-policy";
import { resolveOwnerBillingDueForEscalation } from "@/lib/owner-billing-due";
import { ownerBillingDueWithGraceDays } from "@/lib/owner-billing-grace";
import { isOwnerWithinBillingTrial } from "@/lib/owner-subscription-next-charge";

export type DirectoryWorkspaceStanding = "ACTIVE" | "PAYMENT_REQUIRED" | "SUSPENDED";

export type DirectoryStandingOwner = {
  workspaceStanding: DirectoryWorkspaceStanding;
  workspaceStandingNote?: string | null;
  workspaceStandingSetAt?: string | Date | null;
  stripeSubscriptionStatus?: string | null;
  stripeSubscriptionId?: string | null;
  stripeCurrentPeriodEnd?: string | Date | null;
  createdAt: string | Date;
  ownerSubscriptionNextChargeAt?: string | Date | null;
  referralCreditBalanceMonths?: number;
  referralCreditBalanceDays?: number;
  closureRequestedAt?: string | Date | null;
};

/** Directory display: surface unpaid immediately (cron may lag). */
const DISPLAY_POLICY: OwnerBillingEscalationPolicy = {
  configured: false,
  hoursAfterDueForHold: 12,
  daysOnHoldBeforeSuspend: 5,
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Stripe statuses that mean a live NXRENT plan subscription still exists. */
const LIVE_STRIPE_STATUSES = new Set(["active", "trialing", "past_due", "unpaid"]);

function asDate(value: string | Date | null | undefined): Date | null {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function normalizedStripeStatus(status: string | null | undefined): string {
  return status?.trim().toLowerCase() ?? "";
}

/** True when Stripe still has a live (or delinquent) owner subscription. */
export function hasLiveOwnerStripePlan(
  owner: Pick<
    DirectoryStandingOwner,
    "stripeSubscriptionStatus" | "stripeSubscriptionId" | "stripeCurrentPeriodEnd"
  >,
  now: Date = new Date(),
): boolean {
  const status = normalizedStripeStatus(owner.stripeSubscriptionStatus);
  if (!LIVE_STRIPE_STATUSES.has(status)) return false;
  // active/trialing without a subscription id is not a real plan
  if (
    (status === "active" || status === "trialing") &&
    !owner.stripeSubscriptionId?.trim()
  ) {
    return false;
  }
  // Period already ended — treat as no active plan even if status is stale
  const periodEnd = asDate(owner.stripeCurrentPeriodEnd ?? null);
  if (
    (status === "active" || status === "trialing") &&
    periodEnd &&
    periodEnd.getTime() < now.getTime()
  ) {
    return false;
  }
  return true;
}

function toEscalationInput(owner: DirectoryStandingOwner): OwnerBillingEscalationInput {
  return {
    createdAt: asDate(owner.createdAt) ?? new Date(0),
    ownerSubscriptionNextChargeAt: asDate(owner.ownerSubscriptionNextChargeAt ?? null),
    referralCreditBalanceMonths: owner.referralCreditBalanceMonths ?? 0,
    referralCreditBalanceDays: owner.referralCreditBalanceDays ?? 0,
    stripeSubscriptionStatus: owner.stripeSubscriptionStatus ?? null,
    stripeCurrentPeriodEnd: asDate(owner.stripeCurrentPeriodEnd ?? null),
    workspaceStanding: owner.workspaceStanding,
    workspaceStandingNote: owner.workspaceStandingNote ?? null,
    workspaceStandingSetAt: asDate(owner.workspaceStandingSetAt ?? null),
  };
}

function unpaidStandingFromDue(
  input: OwnerBillingEscalationInput,
  policy: OwnerBillingEscalationPolicy,
  now: Date,
): DirectoryWorkspaceStanding {
  const dueAt = resolveOwnerBillingDueForEscalation(input, now);
  const effectiveDue = ownerBillingDueWithGraceDays(dueAt, input.referralCreditBalanceDays ?? 0);
  const holdAt = ownerBillingHoldThresholdAt(effectiveDue, policy.hoursAfterDueForHold);
  const suspendAt = new Date(holdAt.getTime() + policy.daysOnHoldBeforeSuspend * DAY_MS);
  if (now.getTime() >= suspendAt.getTime()) return "SUSPENDED";
  return "PAYMENT_REQUIRED";
}

/**
 * Past trial, no free credits, and no live Stripe plan → suspended
 * (stale nextChargeAt must not keep these looking Active).
 */
export function isPastTrialWithoutActivePlan(
  owner: DirectoryStandingOwner,
  now: Date = new Date(),
): boolean {
  const input = toEscalationInput(owner);
  if (isOwnerWithinBillingTrial(input.createdAt, now)) return false;
  return !hasLiveOwnerStripePlan(owner, now);
}

/**
 * Directory / profile standing for admin UI.
 * Prefers stored standing, but upgrades ACTIVE when billing signals show unpaid
 * or no active plan (cron / stale Stripe fields may lag).
 *
 * Past-trial with no live plan maps to SUSPENDED for unpaid/gating checks;
 * use {@link resolveDirectoryStandingDisplay} for badges ("No plan" vs "Suspended").
 */
export function resolveDirectoryStanding(
  owner: DirectoryStandingOwner,
  now: Date = new Date(),
): DirectoryWorkspaceStanding {
  const display = resolveDirectoryStandingDisplay(owner, now);
  if (display === "NO_PLAN") return "SUSPENDED";
  return display;
}

/** Badge / filter standing — splits “no plan after trial” from a true billing suspension. */
export type DirectoryStandingDisplay = DirectoryWorkspaceStanding | "NO_PLAN";

export function resolveDirectoryStandingDisplay(
  owner: DirectoryStandingOwner,
  now: Date = new Date(),
): DirectoryStandingDisplay {
  if (owner.workspaceStanding === "SUSPENDED") return "SUSPENDED";

  const input = toEscalationInput(owner);

  // No live plan after trial → No plan (not the same as a payment-hold suspension)
  if (owner.workspaceStanding === "PAYMENT_REQUIRED") {
    if (isOwnerEligibleForHoldEscalation(input, DISPLAY_POLICY, now)) {
      return "SUSPENDED";
    }
    return "PAYMENT_REQUIRED";
  }

  if (shouldPlaceOwnerOnBillingHold(input, DISPLAY_POLICY, now)) {
    return unpaidStandingFromDue(input, DISPLAY_POLICY, now);
  }

  // A lapsed plan stays active only for the same post-due grace window used
  // by reconciliation. After that window it becomes a payment hold.
  if (isPastTrialWithoutActivePlan(owner, now)) return "ACTIVE";

  return "ACTIVE";
}

export function standingDisplayLabel(standing: DirectoryStandingDisplay): string {
  if (standing === "PAYMENT_REQUIRED") return "Pay hold";
  if (standing === "SUSPENDED") return "Suspended";
  if (standing === "NO_PLAN") return "No plan";
  return "Active";
}

/** True when the owner should get stay/renew outreach (suspended, pay hold, or no plan). */
export function isDirectoryBillingOutreachStanding(
  owner: DirectoryStandingOwner,
  now: Date = new Date(),
): boolean {
  const display = resolveDirectoryStandingDisplay(owner, now);
  return display === "SUSPENDED" || display === "NO_PLAN" || display === "PAYMENT_REQUIRED";
}

/** True when the subscription obligation is unpaid / no plan. */
function isDirectoryOwnerBillingUnpaid(
  owner: DirectoryStandingOwner,
  now: Date = new Date(),
): boolean {
  const standing = resolveDirectoryStanding(owner, now);
  return standing === "PAYMENT_REQUIRED" || standing === "SUSPENDED";
}

export type DirectoryNextBillKind =
  | "trial"
  | "stripe"
  | "estimated"
  | "overdue"
  | "no_plan"
  /** Active + future next charge with no live Stripe sub (e.g. yearly one-time). */
  | "prepaid";

/** Paid through a future renewal without a live Stripe subscription. */
function isOwnerPrepaidWithoutStripeSub(
  owner: DirectoryStandingOwner,
  now: Date = new Date(),
): boolean {
  if (owner.workspaceStanding !== "ACTIVE") return false;
  if (hasLiveOwnerStripePlan(owner, now)) return false;
  const next = asDate(owner.ownerSubscriptionNextChargeAt ?? null);
  return Boolean(next && next.getTime() > now.getTime());
}

export function resolveDirectoryNextBillKind(
  owner: DirectoryStandingOwner & {
    isWithinBillingTrial?: boolean;
    nextBillIsEstimated?: boolean;
  },
  now: Date = new Date(),
): DirectoryNextBillKind {
  if (owner.isWithinBillingTrial || isOwnerWithinBillingTrial(asDate(owner.createdAt) ?? new Date(0), now)) {
    return "trial";
  }
  // Yearly one-time (and similar): ACTIVE with a future next bill is paid-through,
  // not "No Stripe sub / Re-subscribe".
  if (isOwnerPrepaidWithoutStripeSub(owner, now)) return "prepaid";
  if (isPastTrialWithoutActivePlan(owner, now)) return "no_plan";
  if (isDirectoryOwnerBillingUnpaid(owner, now)) return "overdue";
  if (owner.nextBillIsEstimated) return "estimated";
  if (hasLiveOwnerStripePlan(owner)) return "stripe";
  return "estimated";
}
