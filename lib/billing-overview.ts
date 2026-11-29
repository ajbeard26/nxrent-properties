import { invoiceIsPastDueForOverdue } from "@/lib/invoice-overdue";

type BillingOverviewPayment = {
  amount: number;
  createdAt: Date | string;
  recordStatus?: string | null;
};

type BillingOverviewInvoice = {
  amount: number;
  status: string;
  createdAt: Date | string;
  dueDate?: Date | string | null;
  payments: BillingOverviewPayment[];
};

type BillingOverviewTenant = {
  status?: string | null;
  monthlyRent?: number | null;
  billingCadence?: string | null;
  accountCreditBalance?: number | null;
  securityDepositAmount?: number | null;
  autoPayEnabled?: boolean | null;
};

export type BillingOverviewSnapshot = {
  monthlyRecurringRevenue: number;
  invoicedThisMonth: number;
  collectedThisMonth: number;
  outstandingBalance: number;
  overdueBalance: number;
  overdueInvoiceCount: number;
  upcomingDueAmount: number;
  upcomingDueCount: number;
  failedPaymentCount: number;
  pendingPaymentCount: number;
  availableCredits: number;
  securityDepositsHeld: number;
  autopayEnabledCount: number;
  activeRenterCount: number;
  autopayRate: number | null;
  collectionRate: number | null;
  openInvoiceCount: number;
};

function toCents(value: number | null | undefined): number {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 100);
}

function fromCents(value: number): number {
  return Math.round(value) / 100;
}

function isSameUtcMonth(value: Date | string, now: Date): boolean {
  const date = new Date(value);
  return (
    Number.isFinite(date.getTime()) &&
    date.getUTCFullYear() === now.getUTCFullYear() &&
    date.getUTCMonth() === now.getUTCMonth()
  );
}

function confirmedPaymentCents(payments: BillingOverviewPayment[]): number {
  return payments.reduce((sum, payment) => {
    const status = String(payment.recordStatus || "CONFIRMED").toUpperCase();
    return status === "CONFIRMED" ? sum + Math.max(0, toCents(payment.amount)) : sum;
  }, 0);
}

function monthlyEquivalentCents(tenant: BillingOverviewTenant): number {
  const amount = Math.max(0, toCents(tenant.monthlyRent));
  const cadence = String(tenant.billingCadence || "MONTHLY").toUpperCase();
  if (cadence === "WEEKLY") return Math.round((amount * 52) / 12);
  if (cadence === "DAILY") return Math.round((amount * 365) / 12);
  return amount;
}

/**
 * Produces owner billing KPIs from one internally consistent snapshot.
 * All arithmetic is performed in integer cents so partial payments cannot
 * overstate receivables or introduce floating-point drift.
 */
export function buildBillingOverviewSnapshot({
  invoices,
  tenants,
  now = new Date(),
  gracePeriodDays,
  upcomingDays = 14,
}: {
  invoices: BillingOverviewInvoice[];
  tenants: BillingOverviewTenant[];
  now?: Date;
  gracePeriodDays: number;
  upcomingDays?: number;
}): BillingOverviewSnapshot {
  const activeTenants = tenants.filter((tenant) => String(tenant.status || "ACTIVE").toUpperCase() === "ACTIVE");
  const upcomingEnd = new Date(now);
  upcomingEnd.setUTCDate(upcomingEnd.getUTCDate() + Math.max(0, Math.floor(upcomingDays)));

  let invoicedThisMonthCents = 0;
  let collectedThisMonthCents = 0;
  let collectedOnThisMonthInvoicesCents = 0;
  let outstandingCents = 0;
  let overdueCents = 0;
  let overdueInvoiceCount = 0;
  let upcomingDueCents = 0;
  let upcomingDueCount = 0;
  let failedPaymentCount = 0;
  let pendingPaymentCount = 0;
  let openInvoiceCount = 0;

  for (const invoice of invoices) {
    const status = String(invoice.status || "PENDING").toUpperCase();
    if (status === "VOID" || status === "CANCELED" || status === "CANCELLED") continue;

    const invoiceCents = Math.max(0, toCents(invoice.amount));
    const issuedThisMonth = isSameUtcMonth(invoice.createdAt, now);
    if (issuedThisMonth) {
      invoicedThisMonthCents += invoiceCents;
      collectedOnThisMonthInvoicesCents += Math.min(invoiceCents, confirmedPaymentCents(invoice.payments));
    }

    for (const payment of invoice.payments) {
      const paymentStatus = String(payment.recordStatus || "CONFIRMED").toUpperCase();
      if (isSameUtcMonth(payment.createdAt, now)) {
        if (paymentStatus === "CONFIRMED") collectedThisMonthCents += Math.max(0, toCents(payment.amount));
        if (paymentStatus === "FAILED") failedPaymentCount += 1;
        if (paymentStatus === "PENDING") pendingPaymentCount += 1;
      }
    }

    if (status === "PAID") continue;
    const balanceCents = Math.max(0, invoiceCents - confirmedPaymentCents(invoice.payments));
    if (balanceCents <= 0) continue;

    openInvoiceCount += 1;
    outstandingCents += balanceCents;
    const overdue = invoiceIsPastDueForOverdue(
      status,
      invoice.dueDate,
      gracePeriodDays,
      now,
      undefined,
      invoice.createdAt,
    );
    if (overdue) {
      overdueCents += balanceCents;
      overdueInvoiceCount += 1;
    }

    if (invoice.dueDate) {
      const due = new Date(invoice.dueDate);
      if (due.getTime() >= now.getTime() && due.getTime() <= upcomingEnd.getTime()) {
        upcomingDueCents += balanceCents;
        upcomingDueCount += 1;
      }
    }
  }

  const monthlyRecurringRevenueCents = activeTenants.reduce(
    (sum, tenant) => sum + monthlyEquivalentCents(tenant),
    0,
  );
  const creditsCents = tenants.reduce(
    (sum, tenant) => sum + Math.max(0, toCents(tenant.accountCreditBalance)),
    0,
  );
  const depositsCents = tenants.reduce(
    (sum, tenant) => sum + Math.max(0, toCents(tenant.securityDepositAmount)),
    0,
  );
  const autopayEnabledCount = activeTenants.filter((tenant) => tenant.autoPayEnabled).length;
  const collectionRate = invoicedThisMonthCents > 0
    ? Math.round((collectedOnThisMonthInvoicesCents / invoicedThisMonthCents) * 100)
    : null;

  return {
    monthlyRecurringRevenue: fromCents(monthlyRecurringRevenueCents),
    invoicedThisMonth: fromCents(invoicedThisMonthCents),
    collectedThisMonth: fromCents(collectedThisMonthCents),
    outstandingBalance: fromCents(outstandingCents),
    overdueBalance: fromCents(overdueCents),
    overdueInvoiceCount,
    upcomingDueAmount: fromCents(upcomingDueCents),
    upcomingDueCount,
    failedPaymentCount,
    pendingPaymentCount,
    availableCredits: fromCents(creditsCents),
    securityDepositsHeld: fromCents(depositsCents),
    autopayEnabledCount,
    activeRenterCount: activeTenants.length,
    autopayRate: activeTenants.length > 0 ? Math.round((autopayEnabledCount / activeTenants.length) * 100) : null,
    collectionRate,
    openInvoiceCount,
  };
}
