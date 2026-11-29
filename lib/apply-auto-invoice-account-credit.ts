import type { PrismaClient } from "@/generated/prisma/client";
import { applyAccountCreditToInvoice } from "@/lib/apply-account-credit-to-invoice";
import { createReceiptCode } from "@/lib/referral-constants";
import { notifyPaymentSettledSideEffects } from "@/lib/payment-settled-notifications";

/** Apply renter account credit to a freshly auto-generated invoice when the owner enabled it. */
export async function applyAutoInvoiceAccountCreditIfEnabled(
  db: PrismaClient,
  params: {
    tenantId: string;
    invoiceId: string;
    billingPeriodKey: string | null;
    autoInvoiceApplyAccountCredit: boolean;
    accountCreditBalance: number;
    ownerIdHint?: string | null;
  },
): Promise<{ creditApplied: number; fullyCovered: boolean }> {
  if (!params.autoInvoiceApplyAccountCredit || params.accountCreditBalance <= 0) {
    return { creditApplied: 0, fullyCovered: false };
  }

  const result = await db.$transaction(async (tx) => {
    const applied = await applyAccountCreditToInvoice({
      tx,
      tenantId: params.tenantId,
      invoiceId: params.invoiceId,
      billingPeriodKey: params.billingPeriodKey,
    });
    if (!applied.ok) return { ok: false as const, error: applied.error };
    if (applied.fullyCovered) {
      await tx.invoice.update({
        where: { id: params.invoiceId },
        data: { status: "PAID", paidAt: new Date() },
      });
      await tx.payment.create({
        data: {
          tenantId: params.tenantId,
          invoiceId: params.invoiceId,
          amount: Math.round(applied.creditApplied * 100) / 100,
          method: "MANUAL",
          recordStatus: "CONFIRMED",
          receiptCode: createReceiptCode(),
          note: "Paid with account credit (auto invoice)",
        },
      });
    }
    return {
      ok: true as const,
      creditApplied: applied.creditApplied,
      fullyCovered: applied.fullyCovered,
    };
  });

  if (!result.ok) {
    console.error(
      `[auto-invoice-credit] tenant=${params.tenantId} invoice=${params.invoiceId}`,
      result.error,
    );
    return { creditApplied: 0, fullyCovered: false };
  }

  if (result.fullyCovered) {
    void notifyPaymentSettledSideEffects({
      invoiceId: params.invoiceId,
      tenantId: params.tenantId,
      amount: result.creditApplied,
      method: "Account credit (auto invoice)",
      ownerIdHint: params.ownerIdHint ?? null,
    }).catch(() => {});
  }

  return { creditApplied: result.creditApplied, fullyCovered: result.fullyCovered };
}
