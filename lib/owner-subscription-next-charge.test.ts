import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addBillingMonths,
  billingDayStart,
  OWNER_BILLING_TIMEZONE,
  ownerBillingTrialEndsAt,
  resolveOwnerBillingDueAt,
  resolveOwnerAdminNextBill,
  resolveOwnerNextChargeAfterStripePayment,
  resolveOwnerNextSubscriptionCharge,
} from "@/lib/owner-subscription-next-charge";

function etWall(d: Date) {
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
      .formatToParts(d)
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

function assertMidnightEt(d: Date, year: number, month: number, day: number) {
  const wall = etWall(d);
  assert.equal(wall.year, year);
  assert.equal(wall.month, month);
  assert.equal(wall.day, day);
  assert.equal(wall.hour, 0);
  assert.equal(wall.minute, 0);
  assert.equal(wall.second, 0);
}

describe("owner NXRENT plan cadence", () => {
  it("ends trial 7 days after signup at midnight ET", () => {
    // Afternoon Eastern on Aug 1 → trial ends midnight ET Aug 8.
    const created = new Date("2026-08-01T18:00:00.000Z");
    const trialEnd = ownerBillingTrialEndsAt(created);
    assertMidnightEt(trialEnd, 2026, 8, 8);
  });

  it("snaps billingDayStart across EST and EDT", () => {
    // January (EST, UTC-5)
    assertMidnightEt(billingDayStart(new Date("2026-01-15T20:00:00.000Z")), 2026, 1, 15);
    // July (EDT, UTC-4)
    assertMidnightEt(billingDayStart(new Date("2026-07-15T20:00:00.000Z")), 2026, 7, 15);
  });

  it("keeps the trial-end day when adding a month", () => {
    const trialEnd = billingDayStart(new Date("2026-08-08T12:00:00.000Z"));
    const next = addBillingMonths(trialEnd, 1);
    assertMidnightEt(next, 2026, 9, 8);
  });

  it("uses trial end as the first unpaid due date", () => {
    const createdAt = new Date("2026-08-01T16:00:00.000Z");
    const due = resolveOwnerBillingDueAt({ createdAt, ownerSubscriptionNextChargeAt: null });
    assertMidnightEt(due.at, 2026, 8, 8);
  });

  it("rolls the upcoming UI date to the next anniversary when overdue", () => {
    const createdAt = new Date("2026-06-01T16:00:00.000Z");
    const now = new Date("2026-08-20T16:00:00.000Z");
    const next = resolveOwnerNextSubscriptionCharge(
      { createdAt, ownerSubscriptionNextChargeAt: null },
      now,
    );
    assert.ok(next.at.getTime() > now.getTime());
    assertMidnightEt(next.at, 2026, 9, 8);
  });

  it("uses Stripe's period end without advancing it a second month", () => {
    const stripePeriodEnd = new Date("2026-09-26T16:00:00.000Z");
    const storedAfterSubscriptionSync = new Date("2026-09-26T16:00:00.000Z");

    const next = resolveOwnerNextChargeAfterStripePayment(
      stripePeriodEnd,
      storedAfterSubscriptionSync,
    );

    assert.equal(etWall(next!).month, 9);
    assert.equal(etWall(next!).day, 26);
    assert.equal(etWall(next!).hour, 0);
  });

  it("falls back to one local month when Stripe has no period end", () => {
    const paidDueAt = billingDayStart(new Date("2026-08-26T16:00:00.000Z"));
    const next = resolveOwnerNextChargeAfterStripePayment(null, paidDueAt);

    assertMidnightEt(next!, 2026, 9, 26);
  });

  it("clamps a Stripe period that jumped an extra month after payment", () => {
    const paidAt = billingDayStart(new Date("2026-08-26T16:00:00.000Z"));
    const stripePeriodEndTwoMonthsOut = new Date("2026-10-26T16:00:00.000Z");
    const next = resolveOwnerNextChargeAfterStripePayment(stripePeriodEndTwoMonthsOut, paidAt, {
      paidAt,
    });
    assertMidnightEt(next!, 2026, 9, 26);
  });

  it("advances yearly renewals by 12 months when Stripe has no period end", () => {
    const paidDueAt = billingDayStart(new Date("2026-08-26T16:00:00.000Z"));
    const next = resolveOwnerNextChargeAfterStripePayment(null, paidDueAt, {
      intervalMonths: 12,
    });
    assertMidnightEt(next!, 2027, 8, 26);
  });

  it("trusts Stripe yearly period end within ~40 days of local +12", () => {
    const paidDueAt = billingDayStart(new Date("2026-08-26T16:00:00.000Z"));
    const stripeYearEnd = new Date("2027-08-28T16:00:00.000Z");
    const next = resolveOwnerNextChargeAfterStripePayment(stripeYearEnd, paidDueAt, {
      paidAt: paidDueAt,
      intervalMonths: 12,
    });
    assertMidnightEt(next!, 2027, 8, 28);
  });

  it("uses a paid Stripe subscription period during the signup trial window", () => {
    const createdAt = new Date("2026-08-01T16:00:00.000Z");
    const now = new Date("2026-08-03T16:00:00.000Z");
    const periodEnd = new Date("2027-08-03T16:00:00.000Z");

    const next = resolveOwnerAdminNextBill(
      {
        createdAt,
        ownerSubscriptionNextChargeAt: null,
        stripeSubscriptionId: "sub_paid_annual",
        stripeSubscriptionStatus: "active",
        stripeCurrentPeriodEnd: periodEnd,
      },
      now,
    );

    assert.equal(next.source, "stripe");
    assertMidnightEt(next.at, 2027, 8, 3);
  });
});
