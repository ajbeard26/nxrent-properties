import { attemptSettlementNotification } from "@/lib/square-recovery-workflow";
import type { PrismaClient } from "@/generated/prisma/client";
import { notifyPaymentSettledSideEffects } from "@/lib/payment-settled-notifications";

/** The lease and persisted queue survive a webhook request ending or SMTP failure. */
export async function deliverSquareSettlementNotifications(db: PrismaClient, paymentId: string) {
  const now = new Date();
  const lease = new Date(now.getTime() + 180_000);
  const claimed = await db.payment.updateMany({ where: { id: paymentId, recordStatus: "CONFIRMED", settlementNotifyPending: true,
    invoice: { status: "PAID" }, OR: [{ settlementNotifyLeaseUntil: null }, { settlementNotifyLeaseUntil: { lt: now } }],
    AND: [{ OR: [{ settlementNotifyNextAt: null }, { settlementNotifyNextAt: { lte: now } }] }],
  }, data: { settlementNotifyLeaseUntil: lease, settlementNotifyAttempts: { increment: 1 } } });
  if (!claimed.count) return;
  await attemptSettlementNotification({
    send: async () => {
    const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId }, select: { invoiceId: true, tenantId: true, amount: true, receiptCode: true } });
    if (!payment.invoiceId) throw new Error("Receipt delivery requires an invoice.");
    await notifyPaymentSettledSideEffects({ invoiceId: payment.invoiceId, tenantId: payment.tenantId, amount: payment.amount, receiptCode: payment.receiptCode, method: "Square", durableDelivery: true });
    },
    complete: async () => { await db.payment.updateMany({ where: { id: paymentId, settlementNotifyLeaseUntil: lease }, data: { settlementNotifyPending: false, settlementNotifiedAt: new Date(), settlementNotifyLeaseUntil: null, settlementNotifyNextAt: null, settlementNotifyError: null } }); },
    retry: async (error) => {
    await db.payment.updateMany({ where: { id: paymentId, settlementNotifyLeaseUntil: lease }, data: { settlementNotifyLeaseUntil: null, settlementNotifyNextAt: new Date(Date.now() + 5 * 60_000), settlementNotifyError: error } });
    },
  });
}

export async function retrySquareSettlementNotifications(db: PrismaClient) {
  const now = new Date();
  const payments = await db.payment.findMany({ where: { recordStatus: "CONFIRMED", settlementNotifyPending: true, invoice: { status: "PAID" },
    OR: [{ settlementNotifyNextAt: null }, { settlementNotifyNextAt: { lte: now } }],
  }, orderBy: { settlementNotifyNextAt: "asc" }, select: { id: true }, take: 50 });
  for (const payment of payments) await deliverSquareSettlementNotifications(db, payment.id);
}
