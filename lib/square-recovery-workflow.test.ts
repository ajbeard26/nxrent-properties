import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { recoverSquareHostedOrder, attemptSettlementNotification } from "./square-recovery-workflow";
import { squareOrderPaymentIds, verifiedSquareHostedPayment } from "./square-hosted-recovery-policy";

const input = { orderId: "order-1", locationId: "salon-location", currency: "usd" };
const payment = { id: "payment-1", order_id: input.orderId, location_id: input.locationId, status: "COMPLETED", amount_money: { amount: 18779, currency: "USD" } };
const order = { id: input.orderId, location_id: input.locationId, state: "COMPLETED", tenders: [{ id: payment.id }] };
function scenario(change: Record<string, unknown> = {}) {
  const paths: string[] = []; const settled: Record<string, unknown>[] = []; let canceled = false;
  return { paths, settled, get canceled() { return canceled; }, ports: {
    read: async (path: string) => { paths.push(path); return path.startsWith("/v2/orders/") ? { order: { ...order, ...change } } : { payment }; },
    settle: async (p: Record<string, unknown>) => { settled.push(p); }, cancelRecord: async () => { canceled = true; },
  } };
}
describe("Square hosted payment recovery", () => {
  it("recovers the actual captured payment through the order tender, with GET-only provider reads", async () => {
    const flow = scenario(); assert.deepEqual(await recoverSquareHostedOrder(input, flow.ports), { settled: true, canceled: false });
    assert.deepEqual(flow.paths, ["/v2/orders/order-1", "/v2/payments/payment-1"]);
    assert.equal(flow.settled[0].id, payment.id); assert.equal(flow.canceled, false);
  });
  it("supports payment_id and legacy tender id without inventing IDs", () => {
    assert.deepEqual(squareOrderPaymentIds({ tenders: [{ payment_id: "p1" }, { id: "p2" }, { paymentId: "p1" }, {}] }), ["p1", "p2"]);
  });
  it("never treats APPROVED authorization or PENDING as captured funds", async () => {
    for (const status of ["APPROVED", "PENDING", "FAILED", "CANCELED"]) {
      const flow = scenario(); const result = await recoverSquareHostedOrder(input, { ...flow.ports, read: async (path) => path.startsWith("/v2/orders/") ? { order } : { payment: { ...payment, status } } });
      assert.equal(result.settled, false); assert.equal(flow.settled.length, 0); assert.equal(flow.canceled, false);
    }
  });
  it("does not settle just because an order is completed without a payment tender", async () => {
    const flow = scenario({ tenders: [] }); assert.equal((await recoverSquareHostedOrder(input, flow.ports)).settled, false); assert.equal(flow.settled.length, 0);
  });
  it("keeps open checkouts intact instead of clearing a payment still in flight", async () => {
    const flow = scenario({ state: "OPEN", tenders: [] }); assert.deepEqual(await recoverSquareHostedOrder(input, flow.ports), { settled: false, canceled: false }); assert.equal(flow.canceled, false);
  });
  it("only clears after Square confirms a canceled order with no payment", async () => {
    const flow = scenario({ state: "CANCELED", tenders: [] }); assert.deepEqual(await recoverSquareHostedOrder(input, flow.ports), { settled: false, canceled: true }); assert.equal(flow.canceled, true);
  });
  it("rejects different locations, orders, currency and payment identity", () => {
    for (const change of [{ location_id: "other-salon" }, { order_id: "other-order" }, { id: "other-payment" }, { amount_money: { amount: 18779, currency: "CAD" } }]) {
      assert.throws(() => verifiedSquareHostedPayment({ ...input, paymentId: payment.id, payment: { ...payment, ...change } }), /does not match/);
    }
  });
  it("leaves split tender and foreign orders pending for review", async () => {
    for (const change of [{ location_id: "other-location" }, { id: "other-order" }, { tenders: [{ id: "p1" }, { id: "p2" }] }]) {
      const flow = scenario(change); await assert.rejects(recoverSquareHostedOrder(input, flow.ports)); assert.equal(flow.settled.length, 0); assert.equal(flow.canceled, false);
    }
  });
  it("provider errors or amount rejection cannot fall through to clearing", async () => {
    const flow = scenario(); await assert.rejects(recoverSquareHostedOrder(input, { ...flow.ports, read: async () => { throw new Error("Square unauthorized"); } }), /unauthorized/);
    await assert.rejects(recoverSquareHostedOrder(input, { ...flow.ports, settle: async () => { throw new Error("amount mismatch"); } }), /amount mismatch/); assert.equal(flow.canceled, false);
  });
});

describe("durable Square settlement notification attempt", () => {
  it("awaits receipt delivery before marking the queue complete", async () => {
    const events: string[] = [];
    await attemptSettlementNotification({ send: async () => { await Promise.resolve(); events.push("smtp accepted"); }, complete: async () => { events.push("complete"); }, retry: async () => { events.push("retry"); } });
    assert.deepEqual(events, ["smtp accepted", "complete"]);
  });
  it("leaves a committed payment intact and queues a failed email for restart retry", async () => {
    let sent = 0; let done = false; const failures: string[] = [];
    const ports = { send: async () => { if (++sent === 1) throw new Error("SMTP temporarily unavailable"); }, complete: async () => { done = true; }, retry: async (error: string) => { failures.push(error); } };
    await attemptSettlementNotification(ports); assert.equal(done, false); assert.deepEqual(failures, ["SMTP temporarily unavailable"]);
    await attemptSettlementNotification(ports); assert.equal(done, true); assert.equal(sent, 2);
  });
});
