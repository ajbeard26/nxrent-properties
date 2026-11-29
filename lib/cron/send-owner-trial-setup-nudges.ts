import { prisma } from "@/lib/prisma";
import { sendOwnerTrialSetupNudgeEmail, getSmtpConfig } from "@/lib/email";
import { isDemoEmail } from "@/lib/demo-sandbox";
import { isOwnerWithinBillingTrial } from "@/lib/owner-subscription-next-charge";
import {
  ownerProviderStatusFromSettings,
  ownerStripeConnectReady,
} from "@/lib/payment-options";

function daysSince(createdAt: Date, now: Date): number {
  const ms = now.getTime() - createdAt.getTime();
  return Math.floor(ms / (24 * 60 * 60 * 1000));
}

type SendOwnerTrialSetupNudgesResult = {
  ok: true;
  smtpEnabled: boolean;
  processed: number;
  sent3d: number;
  sent6d: number;
  ineligible: number;
  noNudgeDue: number;
  failed: number;
};

/**
 * Daily: email trialing owners on day 3 and day 6 if they still lack suites
 * and/or a ready payment processor.
 */
export async function sendOwnerTrialSetupNudges(): Promise<SendOwnerTrialSetupNudgesResult> {
  const smtp = await getSmtpConfig();
  if (!smtp.enabled) {
    return {
      ok: true,
      smtpEnabled: false,
      processed: 0,
      sent3d: 0,
      sent6d: 0,
      ineligible: 0,
      noNudgeDue: 0,
      failed: 0,
    };
  }

  const owners = await prisma.salonOwner.findMany({
    where: {
      closureRequestedAt: null,
      userId: { not: null },
    },
    select: {
      id: true,
      email: true,
      name: true,
      salonName: true,
      createdAt: true,
      billingTrialSetupNudge3dSentAt: true,
      billingTrialSetupNudge6dSentAt: true,
      paymentMode: true,
      acceptCashPayments: true,
      acceptSquarePayments: true,
      acceptStripePayments: true,
      squareApplicationId: true,
      squareAccessToken: true,
      squareLocationId: true,
      stripePublishableKey: true,
      stripeSecretKey: true,
      stripeWebhookSecret: true,
      stripeConnectAccountId: true,
      stripeConnectChargesEnabled: true,
      stripeConnectPayoutsEnabled: true,
    },
  });

  const now = new Date();
  let processed = 0;
  let sent3d = 0;
  let sent6d = 0;
  let ineligible = 0;
  let noNudgeDue = 0;
  let failed = 0;

  for (const owner of owners) {
    const to = owner.email?.trim();
    if (!to || isDemoEmail(to)) {
      ineligible += 1;
      continue;
    }
    if (!isOwnerWithinBillingTrial(owner.createdAt, now)) {
      noNudgeDue += 1;
      continue;
    }

    const ageDays = daysSince(owner.createdAt, now);
    const due3 = ageDays >= 3 && !owner.billingTrialSetupNudge3dSentAt;
    const due6 = ageDays >= 6 && !owner.billingTrialSetupNudge6dSentAt;
    if (!due3 && !due6) {
      noNudgeDue += 1;
      continue;
    }

    const suiteCount = await prisma.suite.count({
      where: { location: { ownerId: owner.id } },
    });
    const providerStatus = ownerProviderStatusFromSettings(owner);
    const stripeConnectReady = ownerStripeConnectReady(owner);
    const hasPaymentProvider =
      providerStatus.squareReady ||
      (owner.paymentMode === "PLATFORM_COLLECT" ? stripeConnectReady : providerStatus.stripeReady);

    const missingSuite = suiteCount === 0;
    const missingProcessor = !hasPaymentProvider;
    if (!missingSuite && !missingProcessor) {
      noNudgeDue += 1;
      continue;
    }

    const variant = due6 ? ("6d" as const) : ("3d" as const);
    processed += 1;
    const ownerName = owner.name?.trim() || owner.salonName?.trim() || to;
    const salonName = owner.salonName?.trim() || ownerName;

    const r = await sendOwnerTrialSetupNudgeEmail({
      to,
      variant,
      ownerName,
      salonName,
      missingSuite,
      missingProcessor,
      ownerId: owner.id,
    });

    if (r.ok) {
      if (variant === "6d") {
        sent6d += 1;
        await prisma.salonOwner.update({
          where: { id: owner.id },
          data: {
            billingTrialSetupNudge6dSentAt: new Date(),
            ...(due3 ? { billingTrialSetupNudge3dSentAt: new Date() } : {}),
          },
        });
      } else {
        sent3d += 1;
        await prisma.salonOwner.update({
          where: { id: owner.id },
          data: { billingTrialSetupNudge3dSentAt: new Date() },
        });
      }
    } else {
      failed += 1;
    }
  }

  return {
    ok: true,
    smtpEnabled: true,
    processed,
    sent3d,
    sent6d,
    ineligible,
    noNudgeDue,
    failed,
  };
}
