import { prisma } from "@/lib/prisma";
import { reconcileStaleTenantPayments } from "@/lib/reconcile-tenant-invoice-payments";
import { invoiceHasSettlingAchPaymentWhere } from "@/lib/invoice-settling-payment";
import {
  invoiceIsPastDueForOverdue,
  resolveOwnerInvoiceGracePeriodDays,
} from "@/lib/invoice-overdue";
import { parseAdvancedBillingSchedule } from "@/lib/advanced-billing-schedule";

type MarkInvoicesOverdueResult = {
  ok: true;
  markedOverdue: number;
  revertedToPending: number;
  tenantsUpdated: number;
  tenantsCleared: number;
  reconciledPaid?: number;
};

/** Marks PENDING invoices past the owner's grace period as OVERDUE; reverts premature rows. */
export async function markInvoicesOverdue(): Promise<MarkInvoicesOverdueResult> {
  const reconcile = await reconcileStaleTenantPayments({ limit: 200 }).catch((e) => {
    console.error("[cron overdue] reconcileStaleTenantPayments", e);
    return { checkedInvoices: 0, invoicesPaid: 0, squareSettled: 0 };
  });

  const now = new Date();

  const [policies, openInvoices] = await Promise.all([
    prisma.lateFeePolicy.findMany({
      select: { ownerId: true, gracePeriodDays: true },
    }),
    prisma.invoice.findMany({
      where: {
        status: { in: ["PENDING", "OVERDUE"] },
        dueDate: { not: null },
        NOT: { payments: invoiceHasSettlingAchPaymentWhere },
      },
      select: {
        id: true,
        status: true,
        dueDate: true,
        createdAt: true,
        tenantId: true,
        tenant: {
          select: {
            billingScheduleConfig: true,
            location: { select: { ownerId: true, owner: { select: { timeZone: true } } } },
          },
        },
      },
    }),
  ]);

  const graceByOwnerId = new Map<string, number>();
  for (const policy of policies) {
    graceByOwnerId.set(policy.ownerId, resolveOwnerInvoiceGracePeriodDays(policy));
  }

  const toMarkOverdue: string[] = [];
  const toRevertPending: string[] = [];

  for (const invoice of openInvoices) {
    const grace = invoice.tenant.billingScheduleConfig
      ? parseAdvancedBillingSchedule(invoice.tenant.billingScheduleConfig).graceDays ??
        graceByOwnerId.get(invoice.tenant.location.ownerId) ??
        resolveOwnerInvoiceGracePeriodDays(null)
      : graceByOwnerId.get(invoice.tenant.location.ownerId) ?? resolveOwnerInvoiceGracePeriodDays(null);
    const shouldBeOverdue = invoiceIsPastDueForOverdue(
      invoice.status,
      invoice.dueDate,
      grace,
      now,
      invoice.tenant.location.owner.timeZone,
      invoice.createdAt,
    );

    if (invoice.status === "PENDING" && shouldBeOverdue) {
      toMarkOverdue.push(invoice.id);
    } else if (invoice.status === "OVERDUE" && !shouldBeOverdue) {
      toRevertPending.push(invoice.id);
    }
  }

  let markedOverdue = 0;
  if (toMarkOverdue.length > 0) {
    const result = await prisma.invoice.updateMany({
      where: { id: { in: toMarkOverdue }, status: "PENDING" },
      data: { status: "OVERDUE" },
    });
    markedOverdue = result.count;
  }

  let revertedToPending = 0;
  if (toRevertPending.length > 0) {
    const result = await prisma.invoice.updateMany({
      where: { id: { in: toRevertPending }, status: "OVERDUE" },
      data: { status: "PENDING" },
    });
    revertedToPending = result.count;
  }

  const tenantIdsToFlag = [
    ...new Set(
      openInvoices
        .filter((invoice) => toMarkOverdue.includes(invoice.id))
        .map((invoice) => invoice.tenantId),
    ),
  ];

  let tenantsUpdated = 0;
  if (tenantIdsToFlag.length > 0) {
    const tu = await prisma.tenant.updateMany({
      where: {
        id: { in: tenantIdsToFlag },
        status: { not: "PAST_DUE" },
      },
      data: { status: "PAST_DUE" },
    });
    tenantsUpdated = tu.count;
  }

  let tenantsCleared = 0;
  if (revertedToPending > 0) {
    const pastDueTenants = await prisma.tenant.findMany({
      where: { status: "PAST_DUE" },
      select: {
        id: true,
        billingScheduleConfig: true,
        invoices: {
          where: { status: { in: ["PENDING", "OVERDUE"] }, dueDate: { not: null } },
          select: { status: true, dueDate: true, createdAt: true },
        },
        location: { select: { ownerId: true } },
      },
    });

    const clearIds = pastDueTenants
      .filter((tenant) => {
        const grace = tenant.billingScheduleConfig
          ? parseAdvancedBillingSchedule(tenant.billingScheduleConfig).graceDays ??
            graceByOwnerId.get(tenant.location.ownerId) ??
            resolveOwnerInvoiceGracePeriodDays(null)
          : graceByOwnerId.get(tenant.location.ownerId) ?? resolveOwnerInvoiceGracePeriodDays(null);
        const stillOverdue = tenant.invoices.some((invoice) =>
          invoiceIsPastDueForOverdue(invoice.status, invoice.dueDate, grace, now, undefined, invoice.createdAt),
        );
        return !stillOverdue;
      })
      .map((tenant) => tenant.id);

    if (clearIds.length > 0) {
      const cleared = await prisma.tenant.updateMany({
        where: { id: { in: clearIds }, status: "PAST_DUE" },
        data: { status: "ACTIVE" },
      });
      tenantsCleared = cleared.count;
    }
  }

  return {
    ok: true,
    markedOverdue,
    revertedToPending,
    tenantsUpdated,
    tenantsCleared,
    reconciledPaid: reconcile.invoicesPaid,
  };
}
