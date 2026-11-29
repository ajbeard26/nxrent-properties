import type { PrismaClient } from "@/generated/prisma/client";
import { roundMoney } from "@/lib/account-credit-checkout";

type InvoicePaymentLike = {
  amount: number;
  recordStatus?: string | null;
};

function sumConfirmedInvoicePayments(payments: InvoicePaymentLike[]): number {
  return roundMoney(
    payments
      .filter((p) => (p.recordStatus || "CONFIRMED").toUpperCase() === "CONFIRMED")
      .reduce((sum, payment) => sum + Number(payment.amount || 0), 0),
  );
}

export function invoiceBalanceSnapshot(invoiceAmount: number, payments: InvoicePaymentLike[]) {
  const amountPaid = sumConfirmedInvoicePayments(payments);
  const balanceDue = roundMoney(Math.max(0, invoiceAmount - amountPaid));
  return {
    invoiceAmount: roundMoney(invoiceAmount),
    amountPaid,
    balanceDue,
    isPartiallyPaid: amountPaid > 0.005 && balanceDue > 0.005,
  };
}

type DbLike = Pick<PrismaClient, "invoice">;

const invoiceBalanceSelect = {
  amount: true,
  payments: { select: { amount: true, recordStatus: true } },
} as const;

/** Remaining balance for a tenant-owned open invoice (tenant-scoped). */
export async function fetchTenantInvoiceBalanceDue(
  db: DbLike,
  invoiceId: string,
  tenantId: string,
): Promise<number | null> {
  const row = await db.invoice.findFirst({
    where: { id: invoiceId, tenantId },
    select: invoiceBalanceSelect,
  });
  if (!row) return null;
  return invoiceBalanceSnapshot(row.amount, row.payments).balanceDue;
}
