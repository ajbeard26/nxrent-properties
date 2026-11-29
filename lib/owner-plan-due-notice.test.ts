import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveOwnerPlanDueNotice } from "@/lib/owner-plan-due-notice";

const baseOwner = {
  referralCreditBalanceMonths: 0,
  selectedPlan: "SOLO",
  foundingDiscountApplied: false,
  foundingDiscountPercent: 0,
  referralDiscountAmount: 0,
  stripeSubscriptionId: null,
  stripeSubscriptionStatus: null,
};

describe("owner plan due notice", () => {
  it("uses the actual unpaid due date for payment holds instead of rolling to next month", () => {
    const notice = resolveOwnerPlanDueNotice(
      {
        ...baseOwner,
        createdAt: new Date(2026, 7, 5, 9, 0, 0, 0),
        ownerSubscriptionNextChargeAt: new Date(2026, 7, 19, 12, 0, 0, 0),
        workspaceStanding: "PAYMENT_REQUIRED",
      },
      new Date(2026, 7, 21, 12, 0, 0, 0),
      3,
    );

    assert.ok(notice);
    assert.equal(notice.isOverdue, true);
    assert.equal(notice.dueAt.getFullYear(), 2026);
    assert.equal(notice.dueAt.getMonth(), 7);
    assert.equal(notice.dueAt.getDate(), 19);
    assert.equal(notice.daysUntil, -2);
  });

  it("still shows renewal due information when free months are banked but not applied", () => {
    const notice = resolveOwnerPlanDueNotice(
      {
        ...baseOwner,
        referralCreditBalanceMonths: 1,
        createdAt: new Date(2026, 7, 4, 9, 0, 0, 0),
        ownerSubscriptionNextChargeAt: new Date(2026, 7, 19, 12, 0, 0, 0),
        workspaceStanding: "ACTIVE",
      },
      new Date(2026, 7, 18, 12, 0, 0, 0),
      3,
    );

    assert.ok(notice);
    assert.equal(notice.amountUsd, 33);
    assert.equal(notice.daysUntil, 1);
  });

  it("counts the renewal day on the New York calendar", () => {
    const notice = resolveOwnerPlanDueNotice(
      {
        ...baseOwner,
        createdAt: new Date("2026-01-01T15:00:00.000Z"),
        ownerSubscriptionNextChargeAt: new Date("2026-08-19T04:00:00.000Z"),
        workspaceStanding: "ACTIVE",
      },
      new Date("2026-08-19T03:30:00.000Z"),
      1,
    );

    assert.ok(notice);
    assert.equal(notice.daysUntil, 1);
    assert.equal(notice.isOverdue, false);
  });

  it("skips pre-due on the first post-trial due day (trial-ended covers that morning)", () => {
    // Trial ends 7 days after signup midnight ET (2026-10-08 → 2026-10-15).
    const createdAt = new Date("2026-10-08T16:00:00.000Z");
    const trialEndDue = new Date("2026-10-15T04:00:00.000Z");
    const notice = resolveOwnerPlanDueNotice(
      {
        ...baseOwner,
        createdAt,
        ownerSubscriptionNextChargeAt: trialEndDue,
        workspaceStanding: "ACTIVE",
      },
      new Date("2026-10-15T07:00:00.000Z"),
      1,
    );
    assert.equal(notice, null);
  });

  it("still sends pre-due for later renewals after the first charge day", () => {
    const createdAt = new Date("2026-09-08T16:00:00.000Z");
    // Midnight America/New_York on Nov 15 (EST = UTC-5)
    const laterRenewal = new Date("2026-11-15T05:00:00.000Z");
    const notice = resolveOwnerPlanDueNotice(
      {
        ...baseOwner,
        createdAt,
        ownerSubscriptionNextChargeAt: laterRenewal,
        workspaceStanding: "ACTIVE",
        stripeSubscriptionId: "sub_live",
        stripeSubscriptionStatus: "active",
      },
      // Midday ET on Nov 14 → 1 calendar day before Nov 15 renewal
      new Date("2026-11-14T17:00:00.000Z"),
      1,
    );
    assert.ok(notice);
    assert.equal(notice.isOverdue, false);
    assert.equal(notice.daysUntil, 1);
  });
});
