import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isOwnerEligibleForHoldEscalation,
  shouldPlaceOwnerOnBillingHold,
} from "@/lib/owner-billing-escalation";
import {
  ownerBillingHoldThresholdAt,
  type OwnerBillingEscalationPolicy,
} from "@/lib/owner-billing-escalation-policy";
import { OVERDUE_SUBSCRIPTION_HOLD_NOTE } from "@/lib/owner-billing-standing-constants";

const policy: OwnerBillingEscalationPolicy = {
  configured: true,
  hoursAfterDueForHold: 12,
  daysOnHoldBeforeSuspend: 5,
};

/** Midnight America/New_York on 2026-08-19 (EDT = UTC-4). */
const dueAt = new Date("2026-08-19T04:00:00.000Z");
/** dueAt + 12h grace */
const holdAt = new Date("2026-08-19T16:00:00.000Z");
const activeOwner = {
  createdAt: new Date("2026-07-01T16:00:00.000Z"),
  ownerSubscriptionNextChargeAt: dueAt,
  referralCreditBalanceMonths: 0,
  referralCreditBalanceDays: 0,
  stripeSubscriptionStatus: "active" as string | null,
  workspaceStanding: "ACTIVE" as const,
  workspaceStandingNote: null,
  workspaceStandingSetAt: null,
};

describe("owner billing escalation timing", () => {
  it("starts the payment hold exactly 12 hours after the effective due time", () => {
    assert.equal(
      ownerBillingHoldThresholdAt(dueAt, policy.hoursAfterDueForHold).toISOString(),
      holdAt.toISOString(),
    );
    assert.equal(
      shouldPlaceOwnerOnBillingHold(activeOwner, policy, new Date(holdAt.getTime() - 1)),
      false,
    );
    assert.equal(
      shouldPlaceOwnerOnBillingHold(activeOwner, policy, holdAt),
      true,
    );
  });

  it("honors applied day credits before starting the grace window", () => {
    const creditedOwner = { ...activeOwner, referralCreditBalanceDays: 2 };
    // +2 calendar days from due, then +12h grace → 2026-08-21T16:00:00.000Z
    const creditedHoldAt = new Date("2026-08-21T16:00:00.000Z");
    assert.equal(
      shouldPlaceOwnerOnBillingHold(creditedOwner, policy, new Date(creditedHoldAt.getTime() - 1)),
      false,
    );
    assert.equal(
      shouldPlaceOwnerOnBillingHold(creditedOwner, policy, creditedHoldAt),
      true,
    );
  });

  it("suspends only after five complete days on an automated hold", () => {
    const heldOwner = {
      workspaceStanding: "PAYMENT_REQUIRED" as const,
      workspaceStandingNote: OVERDUE_SUBSCRIPTION_HOLD_NOTE,
      workspaceStandingSetAt: new Date("2026-08-20T04:00:00.000Z"),
    };
    assert.equal(
      isOwnerEligibleForHoldEscalation(heldOwner, policy, new Date("2026-08-25T03:59:59.999Z")),
      false,
    );
    assert.equal(
      isOwnerEligibleForHoldEscalation(heldOwner, policy, new Date("2026-08-25T04:00:00.000Z")),
      true,
    );
  });

  it("does not hold an active subscription before Stripe period end", () => {
    const periodEnd = new Date("2026-08-19T21:37:56.000Z");
    const owner = {
      ...activeOwner,
      stripeCurrentPeriodEnd: periodEnd,
    };
    assert.equal(shouldPlaceOwnerOnBillingHold(owner, policy, holdAt), false);
    assert.equal(
      shouldPlaceOwnerOnBillingHold(owner, policy, new Date(periodEnd.getTime() + 12 * 60 * 60 * 1000)),
      true,
    );
  });

  it("places pay hold immediately when Stripe is past_due (no calendar grace wait)", () => {
    const delinquent = {
      ...activeOwner,
      // Still within 12h of due — calendar grace would normally wait
      stripeSubscriptionStatus: "past_due",
    };
    assert.equal(
      shouldPlaceOwnerOnBillingHold(delinquent, policy, new Date(holdAt.getTime() - 1)),
      true,
    );
  });
});
