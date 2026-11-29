import type { Prisma } from "@/generated/prisma/client";
import { applyAccountCreditToInvoice } from "@/lib/apply-account-credit-to-invoice";
import { resolveMaxCreditToApply } from "@/lib/account-credit-checkout";
import { createReceiptCode } from "@/lib/referral-constants";

type Tx = Prisma.TransactionClient;

export async function applyPortalAccountCreditIfRequested(opts: {
  tx: Tx;
  tenantId: string;
  invoiceId: string;
  billingPeriodKey: string | null;
  invoiceAmount: number;
  useAccountCredit: boolean;
  accountCreditAmount?: unknown;
}) {
  if (!opts.useAccountCredit) {
    return { ok: true as const, covered: false as const, creditApplied: 0 };
  }

  const tenant = await opts.tx.tenant.findUnique({
    where: { id: opts.tenantId },
    select: { accountCreditBalance: true },
  });

  const maxCreditToApply = resolveMaxCreditToApply({
    useAccountCredit: true,
    accountCreditAmount: opts.accountCreditAmount,
    creditBalance: tenant?.accountCreditBalance ?? 0,
    invoiceAmount: opts.invoiceAmount,
  });

  if (maxCreditToApply == null) {
    return { ok: true as const, covered: false as const, creditApplied: 0 };
  }

  const applied = await applyAccountCreditToInvoice({
    tx: opts.tx,
    tenantId: opts.tenantId,
    invoiceId: opts.invoiceId,
    billingPeriodKey: opts.billingPeriodKey,
    maxCreditToApply,
  });

  if (!applied.ok) return { ok: false as const, error: applied.error };

  if (applied.fullyCovered) {
    await opts.tx.invoice.updateMany({
      where: { id: opts.invoiceId, tenantId: opts.tenantId },
      data: { status: "PAID", paidAt: new Date() },
    });
    await opts.tx.payment.create({
      data: {
        tenantId: opts.tenantId,
        invoiceId: opts.invoiceId,
        amount: Math.round(applied.creditApplied * 100) / 100,
        method: "MANUAL",
        recordStatus: "CONFIRMED",
        receiptCode: createReceiptCode(),
        note: "Paid with account credit",
      },
    });
    return { ok: true as const, covered: true as const, creditApplied: applied.creditApplied };
  }

  return {
    ok: true as const,
    covered: false as const,
    creditApplied: applied.creditApplied,
  };
}
