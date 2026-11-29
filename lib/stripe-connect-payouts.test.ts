import assert from "node:assert/strict";
import test from "node:test";
import { formatStripePayoutSchedule, sumCurrencyCents } from "@/lib/stripe-connect-payouts";

test("sumCurrencyCents totals only the requested currency", () => {
  assert.equal(
    sumCurrencyCents([
      { amount: 1250, currency: "usd" },
      { amount: 750, currency: "USD" },
      { amount: 900, currency: "cad" },
    ]),
    2000,
  );
});

test("formatStripePayoutSchedule describes automatic schedules", () => {
  assert.equal(formatStripePayoutSchedule({ interval: "daily" }), "Automatic daily payouts");
  assert.equal(
    formatStripePayoutSchedule({ interval: "weekly", weekly_anchor: "friday" }),
    "Automatic weekly payouts on friday",
  );
  assert.equal(
    formatStripePayoutSchedule({ interval: "monthly", monthly_anchor: 15 }),
    "Automatic monthly payouts on day 15",
  );
  assert.equal(formatStripePayoutSchedule({ interval: "manual" }), "Manual payouts");
});
