import { prisma } from "@/lib/prisma";

type MoveOutBillingInput = {
  ownerId: string;
  tenantId: string;
  applyDepositToBalance?: boolean;
  createFinalInvoiceForRemainder?: boolean;
};

type MoveOutBillingResult = {
  openBalanceBefore: number;
  depositApplied: number;
  depositReturned: number;
  finalInvoiceId: string | null;
  finalInvoiceAmount: number;
};

function roundMoney(n: number) {
  return Math.round(n * 100) / 100;
}

/** Settle open invoices at move-out using deposit credit and optional final invoice. */
export async function settleMoveOutBilling(opts: MoveOutBillingInput): Promise<MoveOutBillingResult> {
  const tenant = await prisma.tenant.findFirst({
    where: { id: opts.tenantId, location: { ownerId: opts.ownerId } },
    select: {
      id: true,
      name: true,
      securityDepositAmount: true,
      accountCreditBalance: true,
    },
  });

  if (!tenant) {
    return {
      openBalanceBefore: 0,
      depositApplied: 0,
      depositReturned: 0,
      finalInvoiceId: null,
      finalInvoiceAmount: 0,
    };
  }

  const openInvoices = await prisma.invoice.findMany({
    where: {
      tenantId: tenant.id,
      status: { in: ["PENDING", "OVERDUE"] },
    },
    select: { id: true, amount: true, payments: { where: { recordStatus: "CONFIRMED" }, select: { amount: true } } },
  });

  let openBalanceBefore = 0;
  for (const inv of openInvoices) {
    const paid = inv.payments.reduce((s, p) => s + Number(p.amount), 0);
    openBalanceBefore += Math.max(0, Number(inv.amount) - paid);
  }
  openBalanceBefore = roundMoney(openBalanceBefore);

  const depositOnFile = roundMoney(Number(tenant.securityDepositAmount ?? 0));
  let depositApplied = 0;
  let depositReturned = 0;
  let finalInvoiceId: string | null = null;
  let finalInvoiceAmount = 0;

  if (opts.applyDepositToBalance && depositOnFile > 0 && openBalanceBefore > 0) {
    depositApplied = roundMoney(Math.min(depositOnFile, openBalanceBefore));
    let remainingCredit = depositApplied;

    for (const inv of openInvoices) {
      if (remainingCredit <= 0) break;
      const paid = inv.payments.reduce((s, p) => s + Number(p.amount), 0);
      const balance = roundMoney(Math.max(0, Number(inv.amount) - paid));
      if (balance <= 0) continue;
      const apply = roundMoney(Math.min(balance, remainingCredit));
      remainingCredit = roundMoney(remainingCredit - apply);

      await prisma.payment.create({
        data: {
          tenantId: tenant.id,
          invoiceId: inv.id,
          amount: apply,
          method: "MANUAL",
          recordStatus: "CONFIRMED",
          note: "Security deposit applied at move-out",
        },
      });

      const newPaid = roundMoney(paid + apply);
      if (newPaid >= Number(inv.amount) - 0.005) {
        await prisma.invoice.update({
          where: { id: inv.id },
          data: { status: "PAID", paidAt: new Date() },
        });
      }
    }

    const depositRemainder = roundMoney(depositOnFile - depositApplied);
    if (depositRemainder > 0) {
      depositReturned = depositRemainder;
      await prisma.tenantSecurityDepositLedger.create({
        data: {
          tenantId: tenant.id,
          amount: -depositRemainder,
          note: "Deposit returned at move-out",
        },
      });
    }

    await prisma.tenant.update({
      where: { id: tenant.id },
      data: { securityDepositAmount: 0 },
    });
  } else if (opts.applyDepositToBalance && depositOnFile > 0 && openBalanceBefore <= 0) {
    depositReturned = depositOnFile;
    await prisma.tenantSecurityDepositLedger.create({
      data: {
        tenantId: tenant.id,
        amount: -depositOnFile,
        note: "Full deposit returned at move-out",
      },
    });
    await prisma.tenant.update({
      where: { id: tenant.id },
      data: { securityDepositAmount: 0 },
    });
  }

  if (opts.createFinalInvoiceForRemainder) {
    const stillOpen = await prisma.invoice.findMany({
      where: { tenantId: tenant.id, status: { in: ["PENDING", "OVERDUE"] } },
      select: {
        id: true,
        amount: true,
        payments: { where: { recordStatus: "CONFIRMED" }, select: { amount: true } },
      },
    });
    let remainder = 0;
    const openIds: string[] = [];
    for (const inv of stillOpen) {
      const paid = inv.payments.reduce((s, p) => s + Number(p.amount), 0);
      const balance = roundMoney(Math.max(0, Number(inv.amount) - paid));
      if (balance > 0) {
        remainder += balance;
        openIds.push(inv.id);
      }
    }
    remainder = roundMoney(remainder);
    if (remainder > 0.01) {
      const due = new Date();
      due.setDate(due.getDate() + 7);
      const created = await prisma.invoice.create({
        data: {
          tenantId: tenant.id,
          amount: remainder,
          status: "PENDING",
          dueDate: due,
          note: "Final move-out balance (consolidated)",
          billingPeriodKey: `moveout-${due.getUTCFullYear()}`,
        },
      });
      finalInvoiceId = created.id;
      finalInvoiceAmount = remainder;

      if (openIds.length > 0) {
        await prisma.invoice.updateMany({
          where: { id: { in: openIds } },
          data: { status: "VOID", note: "Consolidated into final move-out invoice" },
        });
      }
    }
  }

  return {
    openBalanceBefore,
    depositApplied,
    depositReturned,
    finalInvoiceId,
    finalInvoiceAmount,
  };
}
