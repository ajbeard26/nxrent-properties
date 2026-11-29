import { squareOrderPaymentIds, verifiedSquareHostedPayment } from "@/lib/square-hosted-recovery-policy";

/** No charge/capture API is available to this recovery workflow. */
export async function recoverSquareHostedOrder(input: { orderId: string; locationId: string; currency: string }, ports: {
  read: (path: string) => Promise<Record<string, unknown>>;
  settle: (payment: Record<string, unknown>) => Promise<void>;
  cancelRecord: () => Promise<void>;
}) {
  const data = await ports.read(`/v2/orders/${encodeURIComponent(input.orderId)}`);
  const order = data.order as Record<string, unknown> | undefined;
  if (!order || order.id !== input.orderId || String(order.location_id ?? order.locationId ?? "") !== input.locationId) throw new Error("Square order does not match the workspace location. Checkout was not cleared.");
  const ids = squareOrderPaymentIds(order);
  if (ids.length > 1) throw new Error("Split-tender Square checkout requires reconciliation review. Checkout was not cleared.");
  for (const id of ids) {
    const live = await ports.read(`/v2/payments/${encodeURIComponent(id)}`);
    const payment = live.payment as Record<string, unknown> | undefined;
    if (!payment) throw new Error("Square did not return payment confirmation. Checkout was not cleared.");
    if (!verifiedSquareHostedPayment({ payment, paymentId: id, ...input })) continue;
    await ports.settle(payment);
    return { settled: true, canceled: false };
  }
  if (String(order.state).toUpperCase() === "CANCELED" && ids.length === 0) {
    await ports.cancelRecord();
    return { settled: false, canceled: true };
  }
  return { settled: false, canceled: false };
}

/** Delivery errors remain queued after committed settlement; they never undo money. */
export async function attemptSettlementNotification(ports: {
  send: () => Promise<void>; complete: () => Promise<void>; retry: (error: string) => Promise<void>;
}) {
  try { await ports.send(); await ports.complete(); }
  catch (error) { await ports.retry((error instanceof Error ? error.message : "Receipt delivery failed").slice(0, 500)); }
}
