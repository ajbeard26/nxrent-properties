import "server-only";
import { prisma } from "@/lib/prisma";
import { getAmbassadorBalances } from "@/lib/ambassador/balances";

export async function getAmbassadorAdminSummary() {
  const [
    applicationsOpen,
    activePartners,
    awaitingApproval,
    achOpen,
    checkOpen,
    paid,
    failed,
    missingTax,
    missingPayoutMethod,
  ] = await Promise.all([
    prisma.ambassadorProfile.count({ where: { status: { in: ["APPLIED", "UNDER_REVIEW"] } } }),
    prisma.ambassadorProfile.count({ where: { status: { in: ["APPROVED", "ACTIVE"] } } }),
    prisma.ambassadorPayout.aggregate({
      where: { status: "AWAITING_APPROVAL" },
      _sum: { netCents: true },
      _count: true,
    }),
    prisma.ambassadorPayout.aggregate({
      where: { method: "ACH", status: { in: ["APPROVED", "PROCESSING", "ACH_INITIATED"] } },
      _sum: { netCents: true },
      _count: true,
    }),
    prisma.ambassadorPayout.aggregate({
      where: {
        method: "CHECK",
        status: { in: ["APPROVED", "PROCESSING", "CHECK_ISSUED", "CHECK_MAILED"] },
      },
      _sum: { netCents: true },
      _count: true,
    }),
    prisma.ambassadorPayout.aggregate({
      where: { status: "PAID" },
      _sum: { netCents: true },
      _count: true,
    }),
    prisma.ambassadorPayout.aggregate({
      where: { status: { in: ["FAILED", "RETURNED", "VOIDED"] } },
      _sum: { netCents: true },
      _count: true,
    }),
    prisma.ambassadorTaxProfile.count({
      where: {
        w9Status: { in: ["MISSING", "SUBMITTED", "UNDER_REVIEW", "REJECTED", "EXPIRED"] },
        profile: { status: { in: ["APPROVED", "ACTIVE"] } },
      },
    }),
    prisma.ambassadorProfile.count({
      where: {
        status: { in: ["APPROVED", "ACTIVE"] },
        OR: [{ preferredPayoutMethod: null }, { AND: [{ achMethod: null }, { checkMethod: null }] }],
      },
    }),
  ]);

  const activeIds = await prisma.ambassadorProfile.findMany({
    where: { status: { in: ["APPROVED", "ACTIVE"] } },
    select: { id: true },
  });
  let pendingLiability = 0;
  let availableLiability = 0;
  for (const row of activeIds) {
    const b = await getAmbassadorBalances(row.id);
    pendingLiability += b.pendingCents;
    availableLiability += b.availableCents;
  }

  return {
    applicationsOpen,
    activePartners,
    outstandingLiabilityCents: pendingLiability + availableLiability,
    pendingCommissionsCents: pendingLiability,
    availableCommissionsCents: availableLiability,
    awaitingApproval: {
      count: awaitingApproval._count,
      cents: awaitingApproval._sum.netCents ?? 0,
    },
    achOpen: { count: achOpen._count, cents: achOpen._sum.netCents ?? 0 },
    checkOpen: { count: checkOpen._count, cents: checkOpen._sum.netCents ?? 0 },
    completed: { count: paid._count, cents: paid._sum.netCents ?? 0 },
    failed: { count: failed._count, cents: failed._sum.netCents ?? 0 },
    missingTax,
    missingPayoutMethod,
  };
}
