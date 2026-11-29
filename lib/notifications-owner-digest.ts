import { prisma } from "@/lib/prisma";
import { DEFAULT_LEASE_EXPIRY_ALERT_DAYS } from "@/lib/lease-alerts";

export type OwnerDigestRow = {
  id: string;
  title: string;
  body: string | null;
  href: string | null;
  readAt: string | null;
  createdAt: string;
};

function invoiceNeedsAttention(status: string, dueDate: Date | null): boolean {
  if (status === "OVERDUE") return true;
  if (dueDate && new Date(dueDate).getTime() < Date.now()) return true;
  return false;
}

/** Live “needs attention” rows for the salon (invoices, leases, work orders, support). Not persisted. */
export async function buildOwnerDigest(ownerId: string): Promise<OwnerDigestRow[]> {
  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: { leaseExpiryAlertDays: true },
  });
  const leaseWindowDays = owner?.leaseExpiryAlertDays ?? DEFAULT_LEASE_EXPIRY_ALERT_DAYS;
  const leaseWindowEnd = new Date(Date.now() + leaseWindowDays * 24 * 60 * 60 * 1000);

  const [openInvoices, openWorkOrders, openTickets, leaseExpiries] = await Promise.all([
    prisma.invoice.findMany({
      where: {
        status: { in: ["PENDING", "OVERDUE"] },
        /** Use location (not suite) so booth renters without a suite assignment still appear. */
        tenant: { location: { ownerId } },
      },
      orderBy: { updatedAt: "desc" },
      take: 120,
      select: {
        id: true,
        amount: true,
        status: true,
        dueDate: true,
        createdAt: true,
        updatedAt: true,
        tenant: { select: { name: true } },
      },
    }),
    prisma.workOrder.findMany({
      where: {
        ownerId,
        status: { not: "COMPLETED" },
      },
      orderBy: { updatedAt: "desc" },
      take: 15,
      select: {
        id: true,
        title: true,
        status: true,
        priority: true,
        updatedAt: true,
        tenant: { select: { name: true } },
      },
    }),
    prisma.supportTicket.findMany({
      where: {
        ownerId,
        status: { in: ["OPEN", "IN_PROGRESS"] },
      },
      orderBy: { updatedAt: "desc" },
      take: 10,
      select: {
        id: true,
        subject: true,
        status: true,
        updatedAt: true,
      },
    }),
    prisma.tenant.findMany({
      where: {
        location: { ownerId },
        leaseEndsAt: { gte: new Date(), lte: leaseWindowEnd },
      },
      orderBy: { leaseEndsAt: "asc" },
      take: 12,
      select: {
        id: true,
        name: true,
        leaseEndsAt: true,
        suite: {
          select: {
            name: true,
            location: { select: { name: true } },
          },
        },
      },
    }),
  ]);

  const sortedInvoices = [...openInvoices].sort((ia, ib) => {
    const ua = invoiceNeedsAttention(ia.status, ia.dueDate) ? 0 : 1;
    const ub = invoiceNeedsAttention(ib.status, ib.dueDate) ? 0 : 1;
    if (ua !== ub) return ua - ub;
    const da = ia.dueDate ? new Date(ia.dueDate).getTime() : Number.POSITIVE_INFINITY;
    const db = ib.dueDate ? new Date(ib.dueDate).getTime() : Number.POSITIVE_INFINITY;
    return da - db;
  });

  const invoiceDigestCap = 50;
  const invoiceRows: OwnerDigestRow[] = sortedInvoices.slice(0, invoiceDigestCap).map((inv) => {
    const urgent = invoiceNeedsAttention(inv.status, inv.dueDate);
    const dueStr = inv.dueDate ? `Due ${new Date(inv.dueDate).toLocaleDateString()}` : "No due date";
    return {
      id: `digest:invoice:${inv.id}`,
      title: urgent ? "Invoice needs attention" : "Open invoice",
      body: `${inv.tenant.name} · $${Number(inv.amount).toFixed(2)} · ${dueStr}`,
      href: `/invoices?invoice=${encodeURIComponent(inv.id)}`,
      readAt: null,
      /** Sort key / freshness for digest ordering (not a “notification sent at” time). */
      createdAt: inv.updatedAt.toISOString(),
    };
  });

  const leaseRows: OwnerDigestRow[] = leaseExpiries.map((tenant) => ({
    id: `digest:lease:${tenant.id}`,
    title: "Lease expiring soon",
    body: `${tenant.name} · ${tenant.suite?.location.name ?? "Unknown location"} · ${tenant.suite?.name ?? "Unassigned"} · Ends ${tenant.leaseEndsAt?.toLocaleDateString() ?? ""}`,
    href: "/tenants/alerts",
    readAt: null,
    createdAt: tenant.leaseEndsAt?.toISOString() ?? new Date().toISOString(),
  }));

  const workRows: OwnerDigestRow[] = openWorkOrders.map((w) => ({
    id: `digest:work:${w.id}`,
    title: "Maintenance request open",
    body: `${w.tenant.name} · ${w.title} · ${w.status.replace(/_/g, " ")}`,
    href: "/maintenance",
    readAt: null,
    createdAt: w.updatedAt.toISOString(),
  }));

  const supportRows: OwnerDigestRow[] = openTickets.map((t) => ({
    id: `digest:support:${t.id}`,
    title: "Support ticket open",
    body: t.subject,
    href: `/support?ticket=${encodeURIComponent(t.id)}`,
    readAt: null,
    createdAt: t.updatedAt.toISOString(),
  }));

  return [...leaseRows, ...invoiceRows, ...workRows, ...supportRows];
}
