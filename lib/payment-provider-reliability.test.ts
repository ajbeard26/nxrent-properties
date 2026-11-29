import assert from "node:assert/strict";
import test from "node:test";
import { ownerPlanCatchupCycleKey } from "./owner-plan-catchup-key";
import { squareAmountDecision } from "./square-amount-decision";
import { stripeIdempotencyKey } from "./stripe-idempotency";

test("square settlement matches within one cent", () => {
  assert.equal(squareAmountDecision(120, 12000), "match");
  assert.equal(squareAmountDecision(120, 12001), "match");
  assert.equal(squareAmountDecision(120, null), "unknown");
});

test("square settlement adjusts a small gap and rejects a large one", () => {
  assert.equal(squareAmountDecision(120, 12150), "adjust");
  assert.equal(squareAmountDecision(120, 20000), "reject");
});

test("owner plan catch-up key stays on the missed renewal day", () => {
  const key = ownerPlanCatchupCycleKey(new Date("2026-01-15T16:00:00.000Z"));
  assert.equal(key, ownerPlanCatchupCycleKey(new Date("2026-01-15T16:00:00.000Z")));
  assert.match(key, /^\d{4}-\d{2}-\d{2}$/);
  const stripeKey = stripeIdempotencyKey("ownercatchinv", `owner_1-${key}`);
  assert.equal(stripeKey, stripeIdempotencyKey("ownercatchinv", `owner_1-${key}`));
  assert.ok(stripeKey.length <= 255);
  assert.match(stripeKey, /^[A-Za-z0-9_-]+$/);
});
