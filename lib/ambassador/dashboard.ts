import "server-only";
import { prisma } from "@/lib/prisma";
import { getAmbassadorBalances } from "@/lib/ambassador/balances";
import { ambassadorReferralUrl } from "@/lib/ambassador/codes";
import { getAmbassadorProgramConfig, nextAmbassadorPayoutDate } from "@/lib/ambassador/config";
import { countRoadTo50SalonPartners } from "@/lib/road-to-50";
import { ROAD_TO_50_GOAL } from "@/lib/road-to-50-constants";

export async function getAmbassadorDashboard(profileId: string, origin?: string) {
  const profile = await prisma.ambassadorProfile.findUniqueOrThrow({
    where: { id: profileId },
    include: {
      user: { select: { name: true, email: true } },
      achMethod: { select: { accountLast4: true, bankName: true, verificationStatus: true } },
      checkMethod: { select: { legalPayeeName: true, city: true, state: true } },
    },
  });

  const [balances, config, referralCounts, recentLedger, resources, roadTo50] = await Promise.all([
    getAmbassadorBalances(profileId),
    getAmbassadorProgramConfig(),
    prisma.ambassadorReferral.groupBy({
      by: ["status"],
      where: { profileId },
      _count: { _all: true },
    }),
    prisma.ambassadorCommissionLedger.findMany({
      where: { profileId },
      orderBy: { createdAt: "desc" },
      take: 8,
      select: {
        id: true,
        kind: true,
        status: true,
        amountCents: true,
        createdAt: true,
        note: true,
      },
    }),
    prisma.ambassadorResource.findMany({
      where: { published: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
      take: 4,
    }),
    countRoadTo50SalonPartners().catch(() => 0),
  ]);

  const totalReferred = referralCounts.reduce((n, r) => n + r._count._all, 0);
  const activePaying = referralCounts.find((r) => r.status === "ACTIVE_PAYING")?._count._all ?? 0;
  const roadCurrent = typeof roadTo50 === "number" ? roadTo50 : 0;

  const monthlyRecurring = await prisma.ambassadorCommissionLedger.aggregate({
    where: {
      profileId,
      status: { in: ["PENDING", "AVAILABLE", "PAID"] },
      amountCents: { gt: 0 },
      createdAt: { gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) },
    },
    _sum: { amountCents: true },
  });

  return {
    welcomeName: profile.displayName || profile.user.name || profile.user.email,
    status: profile.status,
    tier: profile.tier,
    referralCode: profile.referralCode,
    referralUrl: ambassadorReferralUrl(profile.referralCode, origin),
    preferredPayoutMethod: profile.preferredPayoutMethod,
    payoutSecurityHoldUntil: profile.payoutSecurityHoldUntil?.toISOString() ?? null,
    ach: profile.achMethod,
    check: profile.checkMethod
      ? {
          legalPayeeName: profile.checkMethod.legalPayeeName,
          location: `${profile.checkMethod.city}, ${profile.checkMethod.state}`,
        }
      : null,
    totals: {
      referredBusinesses: totalReferred,
      activePayingBusinesses: activePaying,
      monthlyRecurringCents: monthlyRecurring._sum.amountCents ?? 0,
      pendingCents: balances.pendingCents,
      availableCents: balances.availableCents,
      lifetimeCents: balances.lifetimeEarnedCents,
    },
    nextPayoutAt: nextAmbassadorPayoutDate(new Date(), config.payoutProcessingDay).toISOString(),
    minimumPayoutCents: config.minimumPayoutCents,
    recentActivity: recentLedger.map((r) => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
    })),
    resources,
    roadTo50: {
      current: roadCurrent,
      goal: ROAD_TO_50_GOAL,
      remaining: Math.max(0, ROAD_TO_50_GOAL - roadCurrent),
    },
  };
}
