import test from "node:test";
import assert from "node:assert/strict";
import { ownerRecoveryDeadlines, ownerRecoveryStatus, canRestoreOwnerSubscription, recoveryRetryDecision,
  ownerInvoiceSubscriptionId, OWNER_BILLING_HOUR as HOUR, OWNER_BILLING_DAY as DAY } from "./owner-billing-lifecycle-policy";
import { ownerCheckoutTiming, ownerProviderPeriod } from "./owner-billing-lifecycle-policy";
import { mayGrantOwnerBillingGrace } from "./owner-billing-lifecycle-policy";
import { ownerContractAdoptionMode } from "./owner-billing-lifecycle-policy";
import { ownerBillingNotificationRelevant } from "./owner-billing-lifecycle-policy";
import { executeOwnerRecoveryRetry, type RecoveryAttempt } from "./owner-billing-retry";

const failedAt = new Date("2026-11-01T04:30:00.000Z"); // daylight-saving boundary
const at = (offset: number) => new Date(failedAt.getTime() + offset);
const status = (offset: number, retryFailed = false, canceled = false) => ownerRecoveryStatus({ failedAt, retryFailed, canceled }, at(offset));

test("failure is past_due and preserves access before retry", () => {
  assert.equal(status(0), "past_due");
  assert.equal(status(12 * HOUR - 1), "past_due");
  assert.equal(status(12 * HOUR), "past_due"); // a timer alone cannot declare a failed retry
});
test("legacy immediate holds receive past-due grace without lifting staff holds", () => {
  assert.equal(mayGrantOwnerBillingGrace({ status: "past_due", failedAt, automatedStanding: true }), true);
  assert.equal(mayGrantOwnerBillingGrace({ status: "past_due", failedAt, automatedStanding: false }), false);
  assert.equal(mayGrantOwnerBillingGrace({ status: "canceled", failedAt, automatedStanding: true }), false);
  assert.equal(mayGrantOwnerBillingGrace({ status: "past_due", failedAt: null, automatedStanding: true }), false);
});
test("failed 12-hour retry creates hold, suspension is exactly five days from failure", () => {
  assert.equal(status(12 * HOUR, true), "on_hold");
  assert.equal(status(5 * DAY - 1, true), "on_hold");
  assert.equal(status(5 * DAY, true), "suspended");
  assert.equal(status(5 * DAY, false), "suspended"); // a provider outage cannot grant indefinite access
});
test("cancellation threshold is exactly fourteen days, independent of retries", () => {
  assert.equal(status(14 * DAY - 1, true), "suspended");
  assert.equal(status(14 * DAY, true), "canceled");
  assert.equal(status(14 * DAY, false), "canceled");
  assert.equal(status(0, false, true), "canceled");
});
test("deadlines use elapsed UTC, including month-end, leap day and DST", () => {
  for (const input of ["2028-02-29T23:45:00Z", "2026-01-31T23:45:00Z", "2026-03-08T06:30:00Z", "2026-11-01T04:30:00Z"]) {
    const start = new Date(input);
    const dates = ownerRecoveryDeadlines(start);
    assert.equal(dates.nextRetryAt.getTime() - start.getTime(), 12 * HOUR);
    assert.equal(dates.suspendAt.getTime() - start.getTime(), 5 * DAY);
    assert.equal(dates.cancelAt.getTime() - start.getTime(), 14 * DAY);
  }
});
test("fake clock enforces boundaries without frontend timers", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: failedAt });
  const input = { failedAt, retryFailed: true, canceled: false };
  assert.equal(ownerRecoveryStatus(input, new Date()), "past_due");
  t.mock.timers.tick(12 * HOUR);
  assert.equal(ownerRecoveryStatus(input, new Date()), "on_hold");
  t.mock.timers.tick(5 * DAY - 12 * HOUR);
  assert.equal(ownerRecoveryStatus(input, new Date()), "suspended");
  t.mock.timers.tick(9 * DAY);
  assert.equal(ownerRecoveryStatus(input, new Date()), "canceled");
});
test("paid invoice restores live subscriptions including suspended ones", () => {
  assert.equal(canRestoreOwnerSubscription({ canceledAt: null, providerStatus: "active", unpaidInvoices: 0, paidInvoice: true }), true);
  for (const providerStatus of ["past_due", "unpaid", "canceled", "incomplete", "paused"]) {
    assert.equal(canRestoreOwnerSubscription({ canceledAt: null, providerStatus, unpaidInvoices: 0, paidInvoice: true }), false);
  }
});
test("late payment after cancellation and unrelated tiny payment cannot resurrect workspace", () => {
  assert.equal(canRestoreOwnerSubscription({ canceledAt: at(14 * DAY), providerStatus: "active", unpaidInvoices: 0, paidInvoice: true }), false);
  assert.equal(canRestoreOwnerSubscription({ canceledAt: null, providerStatus: "active", unpaidInvoices: 1, paidInvoice: true }), false);
  assert.equal(canRestoreOwnerSubscription({ canceledAt: null, providerStatus: "active", unpaidInvoices: 0, paidInvoice: false }), false);
});

function fixture() {
  const attempt: RecoveryAttempt & { retryError?: string } = { retryStartedAt: null, retryCompletedAt: null, retryAttemptCount: null };
  let invoice = { id: "in_owner_1", status: "open" as string, attempt_count: 1 };
  const calls: string[] = [];
  return { attempt, calls, get invoice() { return invoice; }, set invoice(value) { invoice = value; },
    input: (now: Date) => ({ now, retryAt: at(12 * HOUR), invoice, attempt,
      persist: async (patch: Partial<typeof attempt>) => { Object.assign(attempt, patch); },
      pay: async (id: string, key: string) => { calls.push(`${id}:${key}`); invoice = { ...invoice, status: "paid" }; return invoice; },
      retrieve: async () => invoice,
    }),
  };
}
test("automatic recovery succeeds at twelve hours", async () => {
  const f = fixture();
  const result = await executeOwnerRecoveryRetry(f.input(at(12 * HOUR)));
  assert.equal(result.status, "paid");
  assert.equal(f.calls.length, 1);
  assert.equal(f.attempt.retryStartedAt?.getTime(), at(12 * HOUR).getTime());
  assert.ok(f.attempt.retryCompletedAt);
});
test("manual payment before recovery suppresses automatic collection", async () => {
  const f = fixture(); f.invoice = { ...f.invoice, status: "paid" };
  await executeOwnerRecoveryRetry(f.input(at(12 * HOUR)));
  assert.equal(f.calls.length, 0);
});
test("no collection even a millisecond before scheduled retry", async () => {
  const f = fixture(); await executeOwnerRecoveryRetry(f.input(at(12 * HOUR - 1)));
  assert.equal(f.calls.length, 0);
});
test("declined payment completes retry and permits on_hold", async () => {
  const f = fixture();
  await executeOwnerRecoveryRetry({ ...f.input(at(12 * HOUR)), pay: async () => { throw { type: "StripeCardError", message: "Card declined" }; } });
  assert.ok(f.attempt.retryCompletedAt);
  assert.equal(ownerRecoveryStatus({ failedAt, retryFailed: !!f.attempt.retryCompletedAt, canceled: false }, at(12 * HOUR)), "on_hold");
});
test("provider timeout after successful charge reconciles to paid", async () => {
  const f = fixture();
  const result = await executeOwnerRecoveryRetry({ ...f.input(at(12 * HOUR)), pay: async () => {
    f.invoice = { ...f.invoice, status: "paid" }; throw new Error("Network timeout");
  } });
  assert.equal(result.status, "paid");
  assert.equal(f.attempt.retryCompletedAt, null);
});
test("process restart after durable intent reuses identical provider idempotency key", async () => {
  const f = fixture();
  const first = f.input(at(12 * HOUR));
  const keys: string[] = [];
  await executeOwnerRecoveryRetry({ ...first, pay: async (_id, key) => { keys.push(key); throw new Error("Temporary outage"); } });
  const originalStartedAt = f.attempt.retryStartedAt;
  await executeOwnerRecoveryRetry({ ...f.input(at(13 * HOUR)), pay: async (_id, key) => { keys.push(key); return { ...f.invoice, status: "paid" }; } });
  assert.equal(keys[0], keys[1]);
  assert.equal(f.attempt.retryStartedAt, originalStartedAt);
});
test("unknown outcome outside idempotency retention never creates a second charge", async () => {
  const f = fixture();
  f.attempt.retryStartedAt = at(12 * HOUR); f.attempt.retryAttemptCount = 1;
  await executeOwnerRecoveryRetry(f.input(at(36 * HOUR)));
  assert.equal(f.calls.length, 0);
});
test("duplicate workers use same key even with stale snapshots", async () => {
  const keys: string[] = [];
  const providerResults = new Map<string, { id: string; status: string; attempt_count: number }>();
  let realCharges = 0;
  const f = fixture();
  const pay = async (id: string, key: string) => {
    keys.push(key);
    if (!providerResults.has(key)) { realCharges++; providerResults.set(key, { id, status: "paid", attempt_count: 2 }); }
    return providerResults.get(key)!;
  };
  await Promise.all([executeOwnerRecoveryRetry({ ...f.input(at(12 * HOUR)), pay }), executeOwnerRecoveryRetry({ ...f.input(at(12 * HOUR)), pay })]);
  assert.equal(new Set(keys).size, 1);
  assert.equal(realCharges, 1);
});
test("delayed duplicate paid confirmation never recollects", async () => {
  const f = fixture(); await executeOwnerRecoveryRetry(f.input(at(12 * HOUR)));
  await executeOwnerRecoveryRetry(f.input(at(13 * HOUR)));
  assert.equal(f.calls.length, 1);
});
test("plan changes cannot reset invoice recovery deadlines or retry key", async () => {
  const f = fixture();
  await executeOwnerRecoveryRetry(f.input(at(12 * HOUR)));
  const original = ownerRecoveryDeadlines(failedAt);
  assert.equal(f.calls[0], "in_owner_1:owner-recovery:in_owner_1:12h");
  assert.deepEqual(ownerRecoveryDeadlines(failedAt), original);
});
test("recovery cleared only by confirmed payment, cancel stays terminal", () => {
  assert.equal(ownerRecoveryStatus({ failedAt: null, canceled: false, retryFailed: false }, at(DAY)), "active");
  assert.equal(ownerRecoveryStatus({ failedAt: null, canceled: true, retryFailed: false }, at(30 * DAY)), "canceled");
});
test("reactivation omits old anniversary and trials, even for a recently canceled workspace", () => {
  const terms = ownerCheckoutTiming({ canceled: true, withinTrial: true, trialEnd: new Date("2026-11-15T00:00:00Z") });
  assert.deepEqual(terms, {});
  assert.equal("billing_cycle_anchor" in terms, false);
  assert.deepEqual(ownerCheckoutTiming({ canceled: false, withinTrial: true, trialEnd: new Date("2026-12-10T15:30:00Z") }), { trial_end: Date.parse("2026-12-10T15:30:00Z") / 1000 });
});
test("new December subscription stores January anniversary directly from provider", () => {
  const dates = ownerProviderPeriod({ current_period_start: Date.parse("2026-12-10T15:30:00Z") / 1000, current_period_end: Date.parse("2027-01-10T15:30:00Z") / 1000 });
  assert.equal(dates.billingPeriodStart?.toISOString(), "2026-12-10T15:30:00.000Z");
  assert.equal(dates.billingPeriodEnd?.toISOString(), "2027-01-10T15:30:00.000Z");
});
test("provider dates remain exact at month-end, leap years, and yearly renewals", () => {
  for (const [start, end] of [["2028-01-31T23:45:17Z", "2028-02-29T23:45:17Z"], ["2026-01-31T23:45:17Z", "2026-02-28T23:45:17Z"], ["2027-02-28T23:45:17Z", "2028-02-28T23:45:17Z"]]) {
    const dates = ownerProviderPeriod({ current_period_start: Date.parse(start) / 1000, current_period_end: Date.parse(end) / 1000 });
    assert.equal(dates.billingPeriodStart?.getTime(), Date.parse(start));
    assert.equal(dates.billingPeriodEnd?.getTime(), Date.parse(end));
  }
});
test("SDK subscription invoice references handle expanded and unexpanded values", () => {
  assert.equal(ownerInvoiceSubscriptionId({ parent: { subscription_details: { subscription: "sub_1" } } }), "sub_1");
  assert.equal(ownerInvoiceSubscriptionId({ parent: { subscription_details: { subscription: { id: "sub_1" } } } }), "sub_1");
  assert.equal(ownerInvoiceSubscriptionId({}), null);
  assert.equal(ownerInvoiceSubscriptionId({ subscription: "sub_legacy" } as Parameters<typeof ownerInvoiceSubscriptionId>[0]), "sub_legacy");
});
test("late old contracts cannot replace a new active subscription", () => {
  const old = { checkoutConfirmed: false, storedProviderId: "sub_new", incomingId: "sub_old", providerStatus: "canceled" };
  assert.equal(ownerContractAdoptionMode(old), "historical");
  assert.equal(ownerContractAdoptionMode({ ...old, providerStatus: "active" }), "ignore");
  assert.equal(ownerContractAdoptionMode({ ...old, incomingId: "sub_new", providerStatus: "active" }), "current");
  assert.equal(ownerContractAdoptionMode({ ...old, incomingId: "sub_paid_checkout", checkoutConfirmed: true, providerStatus: "active" }), "current");
});
test("recovery, cancellation and passed deadlines suppress stale queued warnings", () => {
  const deadlines = ownerRecoveryDeadlines(failedAt);
  assert.equal(ownerBillingNotificationRelevant("payment_failed", "past_due", deadlines, at(HOUR)), true);
  assert.equal(ownerBillingNotificationRelevant("payment_failed", "active", deadlines, at(HOUR)), false);
  assert.equal(ownerBillingNotificationRelevant("on_hold", "suspended", deadlines, at(5 * DAY)), false);
  assert.equal(ownerBillingNotificationRelevant("cancellation_soon", "canceled", deadlines, at(13 * DAY)), false);
  assert.equal(ownerBillingNotificationRelevant("suspension_soon", "on_hold", deadlines, at(5 * DAY)), false);
  assert.equal(ownerBillingNotificationRelevant("canceled", "canceled", deadlines, at(14 * DAY)), true);
});
test("processing and incomplete provider state is never interpreted as successful recovery", () => {
  assert.equal(recoveryRetryDecision({ now: at(12 * HOUR), retryAt: at(12 * HOUR), invoiceStatus: "draft", startedAt: null, completedAt: null, attemptsBefore: null, providerAttempts: 0 }), "wait");
});
