import "server-only";
import { prisma } from "@/lib/prisma";
import { getAmbassadorProgramConfig } from "@/lib/ambassador/config";
import { postAmbassadorCommission, promoteHeldCommissions } from "@/lib/ambassador/ledger";
import { generateEligibleAmbassadorPayouts } from "@/lib/ambassador/payouts";
import { recordAmbassadorAudit } from "@/lib/ambassador/audit";

/**
 * Promote held commissions, post earnings for active paying referrals (SaaS plan charges),
 * and on the configured processing day generate eligible payouts.
 */
export async function runAmbassadorCommissionsJob(): Promise<{
  promoted: number;
  posted: number;
  payoutsCreated: number;
}> {
  const config = await getAmbassadorProgramConfig();
  const promoted = await promoteHeldCommissions();

  const referrals = await prisma.ambassadorReferral.findMany({
    where: {
      status: { in: ["SIGNED_UP", "ACTIVE_PAYING"] },
      referredOwnerId: { not: null },
      paidMonthsCounted: { lt: config.commissionDurationMonths },
    },
    include: {
      referredOwner: {
        select: {
          id: true,
          selectedPlan: true,
          stripeSubscriptionId: true,
          stripeSubscriptionStatus: true,
        },
      },
      profile: { select: { id: true, status: true } },
    },
    take: 500,
  });

  let posted = 0;
  for (const referral of referrals) {
    if (!referral.referredOwnerId || !referral.referredOwner) continue;
    if (referral.profile.status !== "ACTIVE" && referral.profile.status !== "APPROVED") continue;

    const owner = referral.referredOwner;
    const subOk =
      owner.stripeSubscriptionStatus === "active" ||
      owner.stripeSubscriptionStatus === "trialing" ||
      owner.stripeSubscriptionStatus === "past_due";
    if (!subOk && !owner.stripeSubscriptionId) continue;

    // Approximate monthly commission from catalog plan prices when a live sub exists.
    // Idempotent per calendar month via fingerprint.
    const { PLAN_PRICES } = await import("@/lib/referral-constants");
    const plan = (owner.selectedPlan || "SOLO").toUpperCase();
    const dollars =
      plan === "SCALE"
        ? PLAN_PRICES.SCALE
        : plan === "GROWTH"
          ? PLAN_PRICES.GROWTH
          : PLAN_PRICES.SOLO;
    const chargeCents = Math.round(Number(dollars) * 100);
    const commissionCents = Math.round((chargeCents * config.commissionRateBps) / 10_000);
    if (commissionCents <= 0) continue;

    const monthKey = new Date().toISOString().slice(0, 7);
    const sourceInvoiceId = `saas:${owner.id}:${monthKey}`;
    const result = await postAmbassadorCommission({
      profileId: referral.profileId,
      referralId: referral.id,
      amountCents: commissionCents,
      sourceInvoiceId,
      rateBps: config.commissionRateBps,
      note: `NXRENT plan commission ${monthKey}`,
    });
    if (result.created) {
      posted += 1;
      await prisma.ambassadorReferral.update({
        where: { id: referral.id },
        data: {
          status: "ACTIVE_PAYING",
          firstPaidAt: referral.firstPaidAt ?? new Date(),
          paidMonthsCounted: { increment: 1 },
        },
      });
    }
  }

  const today = new Date().getUTCDate();
  let payoutsCreated = 0;
  if (today === config.payoutProcessingDay) {
    payoutsCreated = await generateEligibleAmbassadorPayouts("system@cron");
  }

  await recordAmbassadorAudit({
    action: "cron.ambassador_commissions",
    meta: { promoted, posted, payoutsCreated },
  });

  return { promoted, posted, payoutsCreated };
}
