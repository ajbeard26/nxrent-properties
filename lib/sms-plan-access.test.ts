import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ownerHasAppliedCreditSmsAccess,
  ownerHasPaidSmsAccess,
} from "@/lib/sms-plan-access";

const now = new Date("2026-08-24T12:00:00.000Z");

describe("SMS plan access", () => {
  it("allows an active paid Stripe subscription", () => {
    assert.equal(
      ownerHasPaidSmsAccess({
        stripeSubscriptionId: "sub_active",
        stripeSubscriptionStatus: "active",
      }),
      true,
    );
  });

  it("allows paid-through coverage without a live Stripe subscription id", () => {
    assert.equal(
      ownerHasPaidSmsAccess(
        {
          billingInterval: "year",
          stripeSubscriptionId: null,
          stripeSubscriptionStatus: null,
          ownerSubscriptionNextChargeAt: new Date("2027-08-19T12:00:00.000Z"),
          workspaceStanding: "ACTIVE",
        },
        now,
      ),
      true,
    );
    assert.equal(
      ownerHasPaidSmsAccess(
        {
          billingInterval: "month",
          stripeSubscriptionId: null,
          stripeSubscriptionStatus: null,
          ownerSubscriptionNextChargeAt: new Date("2026-09-19T12:00:00.000Z"),
          workspaceStanding: "ACTIVE",
        },
        now,
      ),
      true,
    );
  });

  it("does not keep SMS active after paid-through coverage ends", () => {
    assert.equal(
      ownerHasPaidSmsAccess(
        {
          billingInterval: "year",
          stripeSubscriptionId: null,
          stripeSubscriptionStatus: null,
          ownerSubscriptionNextChargeAt: new Date("2026-08-19T12:00:00.000Z"),
          workspaceStanding: "ACTIVE",
        },
        now,
      ),
      false,
    );
  });

  it("does not treat missing next-charge fields as paid SMS access", () => {
    assert.equal(
      ownerHasPaidSmsAccess({
        billingInterval: "year",
        stripeSubscriptionId: null,
        stripeSubscriptionStatus: null,
        workspaceStanding: "ACTIVE",
      }),
      false,
    );
  });

  it("allows a redeemed plan credit during its active coverage period", () => {
    assert.equal(
      ownerHasAppliedCreditSmsAccess(
        {
          referralCreditRedeemedMonths: 1,
          ownerSubscriptionNextChargeAt: new Date("2026-09-19T12:00:00.000Z"),
          workspaceStanding: "ACTIVE",
        },
        now,
      ),
      true,
    );
  });

  it("does not activate SMS for banked but unredeemed credits", () => {
    assert.equal(
      ownerHasAppliedCreditSmsAccess(
        {
          referralCreditRedeemedMonths: 0,
          ownerSubscriptionNextChargeAt: new Date("2026-09-19T12:00:00.000Z"),
          workspaceStanding: "ACTIVE",
        },
        now,
      ),
      false,
    );
  });

  it("does not keep credit SMS active after coverage ends or the workspace is held", () => {
    const coveredOwner = {
      referralCreditRedeemedMonths: 1,
      ownerSubscriptionNextChargeAt: new Date("2026-09-19T12:00:00.000Z"),
    };
    assert.equal(
      ownerHasAppliedCreditSmsAccess(
        { ...coveredOwner, workspaceStanding: "PAYMENT_REQUIRED" },
        now,
      ),
      false,
    );
    assert.equal(
      ownerHasAppliedCreditSmsAccess(
        {
          ...coveredOwner,
          ownerSubscriptionNextChargeAt: new Date("2026-08-19T12:00:00.000Z"),
          workspaceStanding: "ACTIVE",
        },
        now,
      ),
      false,
    );
  });
});
