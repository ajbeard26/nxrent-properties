import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  hasLiveOwnerStripePlan,
  isPastTrialWithoutActivePlan,
  resolveDirectoryNextBillKind,
  resolveDirectoryStanding,
  resolveDirectoryStandingDisplay,
} from "@/lib/admin-directory-standing";

const now = new Date("2026-08-01T17:00:00.000Z");
const createdLongAgo = "2026-01-01T12:00:00.000Z";

describe("admin directory standing", () => {
  it("keeps a past-trial owner active until the due date and grace window pass", () => {
    const owner = {
      workspaceStanding: "ACTIVE" as const,
      createdAt: createdLongAgo,
      ownerSubscriptionNextChargeAt: "2026-09-01T12:00:00.000Z",
      stripeSubscriptionStatus: "canceled",
      stripeSubscriptionId: "sub_old",
      referralCreditBalanceMonths: 0,
    };
    assert.equal(hasLiveOwnerStripePlan(owner, now), false);
    assert.equal(isPastTrialWithoutActivePlan(owner, now), true);
    assert.equal(resolveDirectoryStandingDisplay(owner, now), "ACTIVE");
    assert.equal(resolveDirectoryStanding(owner, now), "ACTIVE");
    // Future next charge + ACTIVE → prepaid (not "Re-subscribe")
    assert.equal(resolveDirectoryNextBillKind(owner, now), "prepaid");
  });

  it("treats Lux-style yearly one-time as prepaid next bill, not no_plan", () => {
    const owner = {
      workspaceStanding: "ACTIVE" as const,
      createdAt: "2026-10-09T12:00:00.000Z",
      ownerSubscriptionNextChargeAt: "2027-10-16T04:00:00.000Z",
      stripeSubscriptionStatus: null,
      stripeSubscriptionId: null,
      referralCreditBalanceMonths: 0,
    };
    assert.equal(
      resolveDirectoryNextBillKind(owner, new Date("2026-10-16T20:00:00.000Z")),
      "prepaid",
    );
  });

  it("moves an owner without an active plan to hold 12 hours after due", () => {
    const owner = {
      workspaceStanding: "ACTIVE" as const,
      createdAt: createdLongAgo,
      ownerSubscriptionNextChargeAt: "2026-07-31T12:00:00.000Z",
      stripeSubscriptionStatus: null,
      stripeSubscriptionId: null,
      referralCreditBalanceMonths: 0,
      nextBillIsEstimated: false,
    };
    assert.equal(resolveDirectoryStandingDisplay(owner, now), "PAYMENT_REQUIRED");
    assert.equal(resolveDirectoryStanding(owner, now), "PAYMENT_REQUIRED");
    assert.equal(resolveDirectoryNextBillKind(owner, now), "no_plan");
  });

  it("does not treat banked free months as an active applied plan", () => {
    const owner = {
      workspaceStanding: "ACTIVE" as const,
      createdAt: createdLongAgo,
      ownerSubscriptionNextChargeAt: "2026-09-01T12:00:00.000Z",
      stripeSubscriptionStatus: null,
      stripeSubscriptionId: null,
      referralCreditBalanceMonths: 2,
      nextBillIsEstimated: false,
    };
    assert.equal(isPastTrialWithoutActivePlan(owner, now), true);
    assert.equal(resolveDirectoryStandingDisplay(owner, now), "ACTIVE");
  });

  it("keeps Active + live Stripe plan, even with closure scheduled", () => {
    const owner = {
      workspaceStanding: "ACTIVE" as const,
      createdAt: createdLongAgo,
      ownerSubscriptionNextChargeAt: "2026-09-01T12:00:00.000Z",
      stripeSubscriptionStatus: "active",
      stripeSubscriptionId: "sub_live",
      stripeCurrentPeriodEnd: "2026-09-01T12:00:00.000Z",
      referralCreditBalanceMonths: 0,
      closureRequestedAt: "2026-07-20T12:00:00.000Z",
    };
    assert.equal(hasLiveOwnerStripePlan(owner, now), true);
    assert.equal(resolveDirectoryStandingDisplay(owner, now), "ACTIVE");
    assert.equal(resolveDirectoryStanding(owner, now), "ACTIVE");
  });

  it("does not suspend an ended Stripe plan before its next charge is due", () => {
    const owner = {
      workspaceStanding: "ACTIVE" as const,
      createdAt: createdLongAgo,
      ownerSubscriptionNextChargeAt: "2026-09-01T12:00:00.000Z",
      stripeSubscriptionStatus: "active",
      stripeSubscriptionId: "sub_stale",
      stripeCurrentPeriodEnd: "2026-07-01T12:00:00.000Z",
      referralCreditBalanceMonths: 0,
    };
    assert.equal(hasLiveOwnerStripePlan(owner, now), false);
    assert.equal(resolveDirectoryStandingDisplay(owner, now), "ACTIVE");
  });

  it("keeps true stored Suspended distinct from No plan", () => {
    const owner = {
      workspaceStanding: "SUSPENDED" as const,
      createdAt: createdLongAgo,
      ownerSubscriptionNextChargeAt: "2026-07-01T12:00:00.000Z",
      stripeSubscriptionStatus: "canceled",
      stripeSubscriptionId: "sub_old",
      referralCreditBalanceMonths: 0,
      workspaceStandingNote: "Workspace placed on billing hold: subscription payment failed.",
    };
    assert.equal(resolveDirectoryStandingDisplay(owner, now), "SUSPENDED");
  });
});
