import type { PrismaClient } from "@/generated/prisma/client";
import { applySquarePaymentResultToRecord } from "@/lib/square-payment-settlement";
import { extractSquareAmountCents } from "@/lib/square-amount";
import { squareConnectBaseUrl } from "@/lib/square-connect-base-url";
import { ensureSquareAccessToken } from "@/lib/square-token-refresh";
import { recoverSquareHostedOrder } from "@/lib/square-recovery-workflow";

const ownerSelect = { id: true, squareApplicationId: true, squareAccessToken: true, squareRefreshToken: true, squareTokenExpiresAt: true, squareViaOAuthConnect: true, squareLocationId: true, currency: true } as const;

/** Read-only provider reconciliation. Never creates, captures or refunds a charge. */
export async function syncSquareHostedPayment(db: PrismaClient, paymentId: string): Promise<{ settled: boolean; canceled: boolean }> {
  const row = await db.payment.findUnique({ where: { id: paymentId }, select: {
    id: true, invoiceId: true, squareOrderId: true, recordStatus: true,
    tenant: { select: { location: { select: { owner: { select: ownerSelect } } }, suite: { select: { location: { select: { owner: { select: ownerSelect } } } } } } },
  } });
  if (!row?.invoiceId || !row.squareOrderId) throw new Error("This checkout has no Square order to verify. Review it in Square before clearing.");
  if (row.recordStatus === "CONFIRMED") return { settled: true, canceled: false };
  const owner = row.tenant.suite?.location.owner ?? row.tenant.location.owner;
  const token = await ensureSquareAccessToken(owner);
  if (!token.ok) throw new Error(token.error);
  const base = squareConnectBaseUrl(owner.squareApplicationId);
  const accessToken = token.accessToken;
  async function read(path: string) {
    const response = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${accessToken}`, "Square-Version": "2025-01-15" }, signal: AbortSignal.timeout(8_000) });
    if (!response.ok) throw new Error(`Square reconciliation failed (${response.status}). Checkout was not cleared.`);
    return await response.json() as Record<string, unknown>;
  }
  return recoverSquareHostedOrder({ orderId: row.squareOrderId, locationId: owner.squareLocationId || "", currency: owner.currency }, {
    read,
    settle: async (payment) => {
      const result = await applySquarePaymentResultToRecord(db, { internalPaymentId: row.id, squarePaymentId: String(payment.id),
        squareStatusUpper: "COMPLETED", squareAmountCents: extractSquareAmountCents(payment), squareLocationId: owner.squareLocationId,
        squareCardDetails: payment.card_details as Record<string, unknown> | undefined,
      });
      if (!result.completed) throw new Error("Square payment needs amount or ownership review. Checkout was not cleared.");
    },
    cancelRecord: async () => { await applySquarePaymentResultToRecord(db, { internalPaymentId: row.id, squarePaymentId: "", squareStatusUpper: "CANCELED", squareLocationId: owner.squareLocationId }); },
  });
}

export async function syncPendingSquareHostedPaymentsForTenant(db: PrismaClient, tenantId: string): Promise<{ checked: number; settled: number }> {
  const pending = await db.payment.findMany({ where: { tenantId, recordStatus: { in: ["PENDING", "FAILED"] }, method: "CARD", invoiceId: { not: null }, squareOrderId: { not: null } }, orderBy: { createdAt: "asc" }, take: 30, select: { id: true } });
  let settled = 0;
  for (const row of pending) {
    try { if ((await syncSquareHostedPayment(db, row.id)).settled) settled++; }
    catch (error) { console.error("[square-hosted-recovery]", row.id, error instanceof Error ? error.message : "Recovery failed"); }
  }
  return { checked: pending.length, settled };
}
