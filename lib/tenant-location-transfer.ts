import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

type Db = PrismaClient | Prisma.TransactionClient;

function startOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export function transferEffectiveIsFuture(effectiveAt: Date, now = new Date()): boolean {
  return startOfUtcDay(effectiveAt).getTime() > startOfUtcDay(now).getTime();
}

function transferProrationAmount(opts: {
  fromMonthlyRent: number;
  toMonthlyRent: number;
  effectiveAt: Date;
}): number {
  const from = Number.isFinite(opts.fromMonthlyRent) ? opts.fromMonthlyRent : 0;
  const to = Number.isFinite(opts.toMonthlyRent) ? opts.toMonthlyRent : 0;
  const delta = to - from;
  if (Math.abs(delta) < 0.01) return 0;
  const y = opts.effectiveAt.getUTCFullYear();
  const m = opts.effectiveAt.getUTCMonth();
  const daysInMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const day = opts.effectiveAt.getUTCDate();
  const daysRemaining = Math.max(0, daysInMonth - day + 1);
  return Math.round((delta * (daysRemaining / daysInMonth)) * 100) / 100;
}

type ApplyTransferRow = {
  id: string;
  tenantId: string;
  ownerId: string;
  toLocationId: string;
  toSuiteId: string | null;
  toLocationName: string;
  toSuiteName: string | null;
  fromLocationName: string;
  fromSuiteName: string | null;
  effectiveAt: Date;
  fromMonthlyRent: number | null;
  toMonthlyRent: number | null;
  createdByUserId: string | null;
};

/** Apply a PENDING (or just-created) transfer: move renter, optional rent + proration invoice. */
export async function applyTenantLocationTransfer(
  db: Db,
  row: ApplyTransferRow,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const tenant = await db.tenant.findUnique({
    where: { id: row.tenantId },
    select: {
      id: true,
      status: true,
      monthlyRent: true,
      suiteId: true,
      locationId: true,
    },
  });
  if (!tenant || tenant.status === "INACTIVE") {
    return { ok: false, error: "Renter is inactive or missing." };
  }

  if (row.toSuiteId) {
    const occupant = await db.tenant.findFirst({
      where: {
        suiteId: row.toSuiteId,
        status: { not: "INACTIVE" },
        id: { not: tenant.id },
      },
      select: { id: true, name: true },
    });
    if (occupant) {
      return { ok: false, error: `Destination suite is occupied by ${occupant.name}.` };
    }
  }

  const fromRent = row.fromMonthlyRent ?? tenant.monthlyRent ?? 0;
  const toRent = row.toMonthlyRent ?? fromRent;
  const proration = transferProrationAmount({
    fromMonthlyRent: fromRent,
    toMonthlyRent: toRent,
    effectiveAt: row.effectiveAt,
  });

  await db.tenant.update({
    where: { id: tenant.id },
    data: {
      locationId: row.toLocationId,
      suiteId: row.toSuiteId,
      ...(Math.abs(toRent - (tenant.monthlyRent ?? 0)) >= 0.01 ? { monthlyRent: toRent } : {}),
    },
  });

  if (Math.abs(proration) >= 0.01) {
    if (proration > 0) {
      const due = new Date(row.effectiveAt);
      due.setUTCDate(due.getUTCDate() + 7);
      await db.invoice.create({
        data: {
          tenantId: tenant.id,
          amount: proration,
          status: "PENDING",
          dueDate: due,
          note: `Transfer proration (rent increase) · ${row.fromLocationName}${row.fromSuiteName ? ` / ${row.fromSuiteName}` : ""} → ${row.toLocationName}${row.toSuiteName ? ` / ${row.toSuiteName}` : ""} · effective ${row.effectiveAt.toISOString().slice(0, 10)}`,
        },
      });
    } else {
      const credit = Math.abs(proration);
      const current = await db.tenant.findUnique({
        where: { id: tenant.id },
        select: { accountCreditBalance: true },
      });
      const newBalance = Math.round(((current?.accountCreditBalance ?? 0) + credit) * 100) / 100;
      await db.tenant.update({
        where: { id: tenant.id },
        data: { accountCreditBalance: newBalance },
      });
      await db.tenantAccountCreditAdjustment.create({
        data: {
          tenantId: tenant.id,
          amount: credit,
          note: `Transfer proration credit (rent decrease) · effective ${row.effectiveAt.toISOString().slice(0, 10)}`.slice(
            0,
            500,
          ),
        },
      });
    }
  }

  await db.tenantLocationTransfer.update({
    where: { id: row.id },
    data: { status: "APPLIED", appliedAt: new Date() },
  });

  return { ok: true };
}

export async function applyDuePendingTenantTransfers(now = new Date()) {
  const due = await prisma.tenantLocationTransfer.findMany({
    where: {
      status: "PENDING",
      effectiveAt: { lte: now },
    },
    orderBy: { effectiveAt: "asc" },
    take: 100,
  });

  let applied = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const row of due) {
    try {
      const result = await prisma.$transaction(async (tx) =>
        applyTenantLocationTransfer(tx, {
          id: row.id,
          tenantId: row.tenantId,
          ownerId: row.ownerId,
          toLocationId: row.toLocationId,
          toSuiteId: row.toSuiteId,
          toLocationName: row.toLocationName,
          toSuiteName: row.toSuiteName,
          fromLocationName: row.fromLocationName,
          fromSuiteName: row.fromSuiteName,
          effectiveAt: row.effectiveAt,
          fromMonthlyRent: row.fromMonthlyRent,
          toMonthlyRent: row.toMonthlyRent,
          createdByUserId: row.createdByUserId,
        }),
      );
      if (result.ok) applied += 1;
      else {
        failed += 1;
        errors.push(`${row.id}: ${result.error}`);
        await prisma.tenantLocationTransfer.update({
          where: { id: row.id },
          data: {
            note: [row.note, `Apply failed: ${result.error}`].filter(Boolean).join(" · ").slice(0, 1000),
          },
        });
      }
    } catch (e) {
      failed += 1;
      errors.push(`${row.id}: ${e instanceof Error ? e.message : "error"}`);
    }
  }

  return { due: due.length, applied, failed, errors: errors.slice(0, 20) };
}
