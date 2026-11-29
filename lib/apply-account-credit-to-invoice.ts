import type { PrismaClient } from "@/generated/prisma/client";
import { invoiceBalanceSnapshot } from "@/lib/invoice-balance";

type TxLike = Omit<
  PrismaClient,
  "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends"
>;

function appendCreditLine(note: string | null | undefined, creditApplied: number) {
  const line = `Account credit applied: $${creditApplied.toFixed(2)}`;
  const base = (note ?? "").trim();
  if (!base) return line;
  if (/account\s+credit\s+applied:/i.test(base)) return base;
  return `${base}\n${line}`;
}

export async function applyAccountCreditToInvoice(opts: {
  tx: TxLike;
  tenantId: string;
  invoiceId: string;
  billingPeriodKey?: string | null;
  maxCreditToApply?: number;
}) {
  const { tx, tenantId, invoiceId, billingPeriodKey, maxCreditToApply } = opts;

  const inv = await tx.invoice.findFirst({
    where: { id: invoiceId, tenantId },
    select: { id: true, amount: true, note: true, status: true },
  });
  if (!inv) return { ok: false as const, error: "Invoice not found" };
  if (inv.status === "PAID" || inv.status === "VOID") {
    return { ok: false as const, error: "Invoice is not eligible for credit" };
  }

  const payments = await tx.payment.findMany({
    where: { invoiceId },
    select: { amount: true, recordStatus: true },
  });

  const { balanceDue } = invoiceBalanceSnapshot(inv.amount, payments);
  if (balanceDue <= 0) {
    return { ok: false as const, error: "Invoice has no remaining balance" };
  }

  const tenant = await tx.tenant.findUnique({
    where: { id: tenantId },
    select: { accountCreditBalance: true },
  });
  const bal = tenant?.accountCreditBalance ?? 0;
  const maxApply =
    maxCreditToApply == null ? balanceDue : Math.min(maxCreditToApply, balanceDue);
  const creditApplied = Math.max(0, Math.round(Math.min(bal, maxApply) * 100) / 100);
  if (!(creditApplied > 0)) {
    return {
      ok: true as const,
      creditApplied: 0,
      nextInvoiceAmount: inv.amount,
      fullyCovered: false,
    };
  }

  const nextAmount = Math.max(0, Math.round((inv.amount - creditApplied) * 100) / 100);

  const debited = await tx.tenant.updateMany({
    where: { id: tenantId, accountCreditBalance: { gte: creditApplied } },
    data: { accountCreditBalance: { decrement: creditApplied } },
  });
  if (debited.count !== 1) {
    return { ok: false as const, error: "Insufficient account credit" };
  }

  await tx.tenantAccountCreditAdjustment.create({
    data: {
      tenantId,
      amount: -Math.abs(creditApplied),
      note: `Applied to invoice ${invoiceId.slice(-8)}`,
      billingPeriodKey: billingPeriodKey ?? null,
    },
  });

  const updated = await tx.invoice.updateMany({
    where: {
      id: invoiceId,
      tenantId,
      status: { in: ["PENDING", "OVERDUE"] },
      amount: inv.amount,
    },
    data: {
      amount: nextAmount,
      note: appendCreditLine(inv.note, creditApplied),
    },
  });
  if (updated.count !== 1) {
    return { ok: false as const, error: "Invoice changed — please retry" };
  }

  return {
    ok: true as const,
    creditApplied,
    nextInvoiceAmount: nextAmount,
    fullyCovered: balanceDue - creditApplied <= 1e-9,
  };
}
