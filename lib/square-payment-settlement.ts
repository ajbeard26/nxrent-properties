import type { PrismaClient } from "@/generated/prisma/client";
import { deliverSquareSettlementNotifications } from "@/lib/square-settlement-notifications";
import { recoveryNextAtAfterStage } from "@/lib/payment-recovery-schedule";
import { squareAmountDecision } from "@/lib/square-amount-decision";

/**
 * Applies Square payment status to our Payment row and, when completed, marks the invoice paid.
 * Used by the Square webhook and by the hosted-checkout return sync when webhooks are delayed or unavailable.
 */
export async function applySquarePaymentResultToRecord(
  db: PrismaClient,
  params: {
    internalPaymentId: string;
    squarePaymentId: string;
    squareStatusUpper: string;
    squareCardDetails?: Record<string, unknown> | undefined;
    squareBankDetails?: Record<string, unknown> | undefined;
    /** Square amount in cents when available from webhook/sync payload. */
    squareAmountCents?: number | null;
    /** Provider location used to bind a shared-app event to the invoice owner. */
    squareLocationId?: string | null;
  },
): Promise<{ handled: boolean; completed: boolean }> {
  const squareStatusUpper = params.squareStatusUpper.trim().toUpperCase();

  const paymentRow = await db.payment.findUnique({
    where: { id: params.internalPaymentId },
    select: {
      id: true,
      invoiceId: true,
      tenantId: true,
      saveMethodOnFile: true,
      amount: true,
      recordStatus: true,
      squarePaymentId: true,
    },
  });

  if (!paymentRow?.invoiceId) return { handled: false, completed: false };
  if (paymentRow.squarePaymentId && params.squarePaymentId && paymentRow.squarePaymentId !== params.squarePaymentId) throw new Error("Square payment identity changed; review is required.");

  const invoice = await db.invoice.findFirst({
    where: { id: paymentRow.invoiceId, tenantId: paymentRow.tenantId },
    select: {
      id: true,
      status: true,
      tenant: {
        select: {
          location: { select: { owner: { select: { squareLocationId: true } } } },
          suite: {
            select: {
              location: { select: { owner: { select: { squareLocationId: true } } } },
            },
          },
        },
      },
    },
  });
  if (!invoice) return { handled: false, completed: false };

  if (params.squareLocationId !== undefined) {
    const eventLocationId = params.squareLocationId?.trim() || "";
    const ownerLocationId =
      invoice.tenant.suite?.location?.owner.squareLocationId?.trim() ||
      invoice.tenant.location?.owner.squareLocationId?.trim() ||
      "";
    if (!eventLocationId || !ownerLocationId || eventLocationId !== ownerLocationId) {
      console.error(`[square-settlement] location mismatch payment=${paymentRow.id}`);
      return { handled: false, completed: false };
    }
  }

  if (paymentRow.recordStatus === "CONFIRMED" && invoice.status === "PAID") {
    await deliverSquareSettlementNotifications(db, paymentRow.id);
    return { handled: true, completed: true };
  }

  const decision = squareAmountDecision(paymentRow.amount, params.squareAmountCents);
  const alreadyConfirmed = paymentRow.recordStatus === "CONFIRMED";
  const isCompleted = squareStatusUpper === "COMPLETED" || alreadyConfirmed;
  const isFailed = squareStatusUpper === "FAILED" || squareStatusUpper === "CANCELED";

  if (isCompleted && decision === "unknown" && !alreadyConfirmed) throw new Error("Square payment amount is required before settlement.");
  if (isCompleted && decision === "reject") {
    console.error(
      `[square-settlement] amount mismatch payment=${paymentRow.id} expected=${paymentRow.amount} square=${params.squareAmountCents}`,
    );
    await db.payment.updateMany({
      where: { id: paymentRow.id, recordStatus: { not: "CONFIRMED" } },
      data: {
        squarePaymentId: params.squarePaymentId || undefined,
        squareStatus: squareStatusUpper || undefined,
        recordStatus: alreadyConfirmed ? "CONFIRMED" : "PENDING",
        note: "Square amount mismatch — invoice left open",
      },
    });
    return { handled: true, completed: false };
  }

  const settledAmount =
    decision === "adjust" && params.squareAmountCents != null
      ? params.squareAmountCents / 100
      : paymentRow.amount;

  const pCardDetails = params.squareCardDetails;
  const pBankDetails = params.squareBankDetails;

  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${paymentRow.invoiceId} FOR UPDATE`;
    const inv = await tx.invoice.findFirst({
      where: { id: paymentRow.invoiceId!, tenantId: paymentRow.tenantId },
      select: { id: true, status: true },
    });
    if (!inv) return;
    const fresh = await tx.payment.findUniqueOrThrow({ where: { id: paymentRow.id }, select: { recordStatus: true } });
    if (fresh.recordStatus === "CONFIRMED" && !isCompleted) return;
    await tx.payment.update({
    where: { id: paymentRow.id },
    data: {
      amount: isCompleted ? settledAmount : undefined,
      squarePaymentId: params.squarePaymentId || undefined,
      squareStatus: squareStatusUpper || undefined,
      recordStatus: isCompleted ? "CONFIRMED" : isFailed ? "FAILED" : "PENDING",
      settledAt: isCompleted && !alreadyConfirmed ? new Date() : undefined,
      ...(isFailed && !alreadyConfirmed
        ? {
            recoveryReason: "FAILED" as const,
            recoveryStage: 0,
            recoveryNextAt: recoveryNextAtAfterStage(0),
          }
        : {}),
      note: isCompleted
        ? decision === "adjust"
          ? `Square payment settled; amount adjusted from ${paymentRow.amount} to ${settledAmount}`
          : "Square payment settled"
        : isFailed
          ? "Square payment failed"
          : "Square payment processing",
    },
  });




    if (isCompleted && (fresh.recordStatus !== "CONFIRMED" || inv.status !== "PAID")) await tx.payment.update({ where: { id: paymentRow.id }, data: { settlementNotifyPending: true, settlementNotifyNextAt: new Date(), settlementNotifyError: null } });
    if (!isCompleted || inv.status === "PAID") return;

    await tx.invoice.update({
      where: { id: inv.id },
      data: { status: "PAID", paidAt: new Date() },
    });

    const remainingOpen = await tx.invoice.count({
      where: { tenantId: paymentRow.tenantId, status: { in: ["PENDING", "OVERDUE"] } },
    });

    await tx.tenant.update({
      where: { id: paymentRow.tenantId },
      data: {
        status: remainingOpen > 0 ? "PAST_DUE" : "ACTIVE",
        ...(paymentRow.saveMethodOnFile
          ? pBankDetails
            ? {
                paymentProvider: "SQUARE" as const,
                paymentMethod: "ACH" as const,
                paymentLast4: (() => {
                  const ach = pBankDetails.ach_details ?? pBankDetails.achDetails;
                  const achObj =
                    ach && typeof ach === "object" && !Array.isArray(ach)
                      ? (ach as Record<string, unknown>)
                      : undefined;
                  const digits = String(
                    achObj?.account_number_suffix ?? pBankDetails.account_number_suffix ?? "",
                  ).trim();
                  return digits || null;
                })(),
              }
            : {
                paymentProvider: "SQUARE",
                paymentMethod: "CARD",
                paymentLast4: (() => {
                  const cd = pCardDetails as Record<string, unknown> | undefined;
                  const card = cd?.card as Record<string, unknown> | undefined;
                  const digits = String(card?.last_4_digits ?? "").trim();
                  return digits || null;
                })(),
              }
          : {}),
      },
    });
  });

  if (isCompleted) await deliverSquareSettlementNotifications(db, paymentRow.id);
  return { handled: true, completed: isCompleted };
}
