import { prisma } from "@/lib/prisma";
import { toCsv } from "@/lib/csv";
import { formatCollectionMethod } from "@/lib/payment-options";
import type { OwnerAccessContext } from "@/lib/owner-permissions";
import { ownerTenantWhere } from "@/lib/owner-permissions";

export type TenantTransactionExportRow = {
  date: string;
  type: string;
  description: string;
  billingPeriod: string;
  amount: number;
  direction: string;
  statusOrMethod: string;
  reference: string;
};

type ExportOptions = {
  ownerId: string;
  tenantId: string;
  from?: Date;
  to?: Date;
  /** When set, enforces location-manager scope via ownerTenantWhere. */
  ctx?: OwnerAccessContext;
};

function inRange(iso: Date, from?: Date, to?: Date): boolean {
  const ms = iso.getTime();
  if (from && ms < from.getTime()) return false;
  if (to && ms > to.getTime()) return false;
  return true;
}

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function isVoidInvoiceStatus(status: string | null | undefined): boolean {
  const normalized = (status || "").trim().toUpperCase();
  return normalized === "VOID" || normalized === "CANCELED" || normalized === "CANCELLED";
}

function voidInvoiceDescription(note: string | null | undefined, amount: number): string {
  const base = note?.trim() || "Invoice canceled";
  const was = `$${Number(amount).toFixed(2)}`;
  if (/(void|canceled|cancelled)/i.test(base)) {
    return `${base} (was ${was})`;
  }
  return `${base} (canceled — was ${was})`;
}

export async function buildTenantTransactionExportRows(
  opts: ExportOptions,
): Promise<{ tenantName: string; rows: TenantTransactionExportRow[] }> {
  const tenant = await prisma.tenant.findFirst({
    where: opts.ctx
      ? { id: opts.tenantId, ...ownerTenantWhere(opts.ctx) }
      : { id: opts.tenantId, location: { ownerId: opts.ownerId } },
    select: {
      name: true,
      moveInDate: true,
      moveOutDate: true,
      invoices: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          amount: true,
          status: true,
          createdAt: true,
          dueDate: true,
          note: true,
          billingPeriodKey: true,
          payments: {
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              amount: true,
              method: true,
              createdAt: true,
              note: true,
              receiptCode: true,
              recordStatus: true,
            },
          },
        },
      },
      accountCreditAdjustments: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          amount: true,
          note: true,
          billingPeriodKey: true,
          createdAt: true,
        },
      },
    },
  });

  if (!tenant) {
    throw new Error("Tenant not found");
  }

  const rows: TenantTransactionExportRow[] = [];

  for (const inv of tenant.invoices) {
    const issued = new Date(inv.createdAt);
    if (!inRange(issued, opts.from, opts.to)) continue;

    if (isVoidInvoiceStatus(inv.status)) {
      rows.push({
        date: ymd(issued),
        type: "Void",
        description: voidInvoiceDescription(inv.note, Number(inv.amount)),
        billingPeriod: inv.billingPeriodKey ?? "",
        amount: Number(inv.amount),
        direction: "voided",
        statusOrMethod: "VOID",
        reference: inv.id,
      });
      continue;
    }

    rows.push({
      date: ymd(issued),
      type: "Invoice",
      description: inv.note?.trim() || "Rent / billing invoice",
      billingPeriod: inv.billingPeriodKey ?? "",
      amount: Number(inv.amount),
      direction: "charged",
      statusOrMethod: inv.status,
      reference: inv.id,
    });

    for (const p of inv.payments) {
      if ((p.recordStatus || "CONFIRMED").toUpperCase() === "FAILED") continue;
      const paid = new Date(p.createdAt);
      if (!inRange(paid, opts.from, opts.to)) continue;
      rows.push({
        date: ymd(paid),
        type: "Payment",
        description: p.note?.trim() || "Payment received",
        billingPeriod: inv.billingPeriodKey ?? "",
        amount: Number(p.amount),
        direction: "paid",
        statusOrMethod: formatCollectionMethod(p.method),
        reference: p.receiptCode ?? p.id,
      });
    }
  }

  for (const adj of tenant.accountCreditAdjustments) {
    const created = new Date(adj.createdAt);
    if (!inRange(created, opts.from, opts.to)) continue;
    const amt = Number(adj.amount);
    rows.push({
      date: ymd(created),
      type: "Account credit",
      description: adj.note?.trim() || "Account credit adjustment",
      billingPeriod: adj.billingPeriodKey ?? "",
      amount: Math.abs(amt),
      direction: amt >= 0 ? "credit_added" : "credit_applied",
      statusOrMethod: amt >= 0 ? "Credit added" : "Credit applied",
      reference: adj.id,
    });
  }

  rows.sort((a, b) => a.date.localeCompare(b.date) || a.type.localeCompare(b.type));

  return { tenantName: tenant.name, rows };
}

export function summarizeTenantTransactionRows(rows: TenantTransactionExportRow[]) {
  let charged = 0;
  let paid = 0;
  for (const row of rows) {
    if (row.direction === "charged") charged += row.amount;
    else if (row.direction === "paid" || row.direction === "credit_applied") paid += row.amount;
  }
  return { charged, paid, net: charged - paid };
}

export function tenantTransactionRowsToCsv(rows: TenantTransactionExportRow[]): string {
  return toCsv(rows, [
    { key: "date", label: "date" },
    { key: "type", label: "type" },
    { key: "description", label: "description" },
    { key: "billingPeriod", label: "billing_period" },
    { key: "amount", label: "amount" },
    { key: "direction", label: "direction" },
    { key: "statusOrMethod", label: "status_or_method" },
    { key: "reference", label: "reference" },
  ]);
}

export function tenantTransactionExportFilename(tenantName: string, suffix?: string): string {
  const slug = tenantName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const day = new Date().toISOString().slice(0, 10);
  return `nxrent-${slug || "renter"}-transactions${suffix ? `-${suffix}` : ""}-${day}.csv`;
}
