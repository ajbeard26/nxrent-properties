import { prisma } from "@/lib/prisma";
import { canUseLateFees } from "@/lib/plans";
import {
  expectedLateFeeChargeCount,
  isLateFeeEligibleNow,
  lateFeeClockStart,
} from "@/lib/late-fee-timing";
import {
  invoiceFollowsAutoLateFee,
  lateFeeAlreadyWaived,
  lateFeeMarkerForInvoice,
} from "@/lib/late-fee-invoice";
import { reconcileInvoiceStripePayments, reconcileStaleTenantPayments } from "@/lib/reconcile-tenant-invoice-payments";
import { invoiceHasSettlingAchPaymentWhere } from "@/lib/invoice-settling-payment";
import { parseAdvancedBillingSchedule } from "@/lib/advanced-billing-schedule";

type AutoApplyLateFeesResult = {
  success: true;
  created: number;
  skipped: number;
  errors?: string[];
};

/** Creates late-fee invoices for owners with auto-apply enabled (same rules as Late fees tab). */
export async function autoApplyLateFees(): Promise<AutoApplyLateFeesResult> {
  const now = new Date();
  await reconcileStaleTenantPayments({ limit: 200 }).catch((e) => {
    console.error("[cron late-fees] reconcileStaleTenantPayments", e);
  });

  const owners = await prisma.salonOwner.findMany({
    where: {
      closureRequestedAt: null,
      lateFeePolicy: {
        enabled: true,
        autoApplyLateFee: true,
      },
    },
    select: {
      id: true,
      selectedPlan: true,
      timeZone: true,
      lateFeePolicy: true,
    },
  });

  let created = 0;
  let skipped = 0;
  const errors: string[] = [];

  for (const owner of owners) {
    const policy = owner.lateFeePolicy as (typeof owner.lateFeePolicy & {
      feeSchedule?: string;
      feeMaxTotal?: number | null;
    }) | null;
    if (!policy || !canUseLateFees(owner.selectedPlan)) {
      skipped++;
      continue;
    }

    const invoices = await prisma.invoice.findMany({
      where: {
        status: { in: ["PENDING", "OVERDUE"] },
        dueDate: { not: null, lt: now },
        tenant: {
          OR: [
            { suite: { location: { ownerId: owner.id } } },
            { location: { ownerId: owner.id } },
          ],
        },
        NOT: [
          { note: { contains: "Late fee applied to invoice" } },
          { payments: invoiceHasSettlingAchPaymentWhere },
        ],
      },
      select: {
        id: true,
        tenantId: true,
        amount: true,
        dueDate: true,
        createdAt: true,
        followAutoLateFeePolicy: true,
        tenant: {
          select: {
            followAutoLateFeePolicy: true,
            billingScheduleConfig: true,
          },
        },
      },
      take: 80,
    });

    for (const inv of invoices) {
      const reconciled = await reconcileInvoiceStripePayments(prisma, inv.id);
      if (reconciled.paid) {
        skipped++;
        continue;
      }

      const fresh = await prisma.invoice.findUnique({
        where: { id: inv.id },
        select: { status: true },
      });
      if (fresh?.status === "PAID") {
        skipped++;
        continue;
      }

      if (!invoiceFollowsAutoLateFee(inv.followAutoLateFeePolicy, inv.tenant.followAutoLateFeePolicy)) {
        skipped++;
        continue;
      }
      if (!inv.dueDate) {
        skipped++;
        continue;
      }
      const dueDate = lateFeeClockStart(new Date(inv.dueDate), inv.createdAt);
      const gracePeriodDays = inv.tenant.billingScheduleConfig
        ? parseAdvancedBillingSchedule(inv.tenant.billingScheduleConfig).graceDays ?? policy.gracePeriodDays
        : policy.gracePeriodDays;
      if (!isLateFeeEligibleNow(dueDate, gracePeriodDays, now, owner.timeZone)) {
        skipped++;
        continue;
      }

      const marker = lateFeeMarkerForInvoice(inv.id);
      const feeSchedule = policy.feeSchedule ?? "ONE_TIME";
      const shouldExist = expectedLateFeeChargeCount(
        now,
        dueDate,
        gracePeriodDays,
        feeSchedule,
        owner.timeZone,
      );
      const existingFees = await prisma.invoice.findMany({
        where: { tenantId: inv.tenantId, note: { contains: marker } },
        select: { id: true, amount: true, status: true },
      });
      if (lateFeeAlreadyWaived(existingFees) || existingFees.length >= shouldExist) {
        skipped++;
        continue;
      }

      const baseFeeAmt =
        policy.feeType === "PERCENT"
          ? Math.round(inv.amount * (policy.feeAmount / 100) * 100) / 100
          : policy.feeAmount;

      if (!Number.isFinite(baseFeeAmt) || baseFeeAmt <= 0) {
        skipped++;
        continue;
      }

      const remainingCap =
        typeof policy.feeMaxTotal === "number" && Number.isFinite(policy.feeMaxTotal)
          ? policy.feeMaxTotal - existingFees.reduce((sum, fee) => sum + Number(fee.amount || 0), 0)
          : Number.POSITIVE_INFINITY;
      if (remainingCap <= 0) {
        skipped++;
        continue;
      }

      try {
        const made = await prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`latefee:${inv.id}`}))`;
          const lockedFees = await tx.invoice.findMany({
            where: { tenantId: inv.tenantId, note: { contains: marker } },
            select: { id: true, amount: true, status: true },
          });
          if (lateFeeAlreadyWaived(lockedFees) || lockedFees.length >= shouldExist) {
            return 0;
          }
          let cap =
            typeof policy.feeMaxTotal === "number" && Number.isFinite(policy.feeMaxTotal)
              ? policy.feeMaxTotal - lockedFees.reduce((sum, fee) => sum + Number(fee.amount || 0), 0)
              : Number.POSITIVE_INFINITY;
          const missing = shouldExist - lockedFees.length;
          let wrote = 0;
          for (let index = 0; index < missing; index += 1) {
            const chargeAmount = Math.min(baseFeeAmt, cap);
            if (!Number.isFinite(chargeAmount) || chargeAmount <= 0) break;
            await tx.invoice.create({
              data: {
                tenantId: inv.tenantId,
                amount: chargeAmount,
                status: "PENDING",
                note: `${marker} #${lockedFees.length + index + 1}`,
                dueDate: new Date(Date.now() + 7 * 86400000),
              },
            });
            wrote += 1;
            cap -= chargeAmount;
            if (cap <= 0) break;
          }
          return wrote;
        });
        created += made;
        if (made === 0) skipped++;
      } catch (e) {
        console.error("cron late-fees create", inv.id, e);
        errors.push(inv.id);
      }
    }
  }

  return {
    success: true,
    created,
    skipped,
    errors: errors.length ? errors : undefined,
  };
}
