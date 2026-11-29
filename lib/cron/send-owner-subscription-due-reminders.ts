import { prisma } from "@/lib/prisma";
import { sendOwnerSubscriptionPreDueEmail, getSmtpConfig } from "@/lib/email";
import { isDemoEmail } from "@/lib/demo-sandbox";
import { createInAppNotificationAndPush } from "@/lib/notify-user-mobile";
import { resolveOwnerPlanDueNotice } from "@/lib/owner-plan-due-notice";
import { ownerPlanRenewalInAppTitle } from "@/lib/owner-plan-renewal-timing";
import { getOwnerSubscriptionReminderPolicy } from "@/lib/owner-subscription-reminder-policy";
import {
  addBillingDays,
  billingDayStart,
  OWNER_BILLING_TIMEZONE,
} from "@/lib/owner-subscription-next-charge";
import { PLAN_PRICES } from "@/lib/referral-constants";
import { zonedParts } from "@/lib/zoned-time";

function sameBillingDay(a: Date, b: Date): boolean {
  const left = zonedParts(a, OWNER_BILLING_TIMEZONE);
  const right = zonedParts(b, OWNER_BILLING_TIMEZONE);
  return left.year === right.year && left.month === right.month && left.day === right.day;
}

function planLabel(plan: string): string {
  const names: Record<string, string> = { SOLO: "Starter", GROWTH: "Growth", SCALE: "Scale" };
  const price = PLAN_PRICES[plan as keyof typeof PLAN_PRICES];
  if (!price || !names[plan]) return plan;
  return `${names[plan]} · $${price}/mo`;
}

function formatUsd(amount: number): string {
  return amount.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  });
}

function formatDueDate(d: Date): string {
  return d.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: OWNER_BILLING_TIMEZONE,
  });
}

type SendOwnerSubscriptionDueRemindersResult = {
  ok: true;
  smtpEnabled: boolean;
  policyEnabled: boolean;
  daysBeforeDue: number;
  checked: number;
  sent: number;
  inAppSent: number;
  skippedNotDue: number;
  skippedZeroAmount: number;
  skippedAlreadySent: number;
  ineligible: number;
  failed: number;
};

/**
 * Daily: email + in-app notices before NXRENT plan renewal (default 1 day ahead).
 */
export async function sendOwnerSubscriptionDueReminders(): Promise<SendOwnerSubscriptionDueRemindersResult> {
  const policy = await getOwnerSubscriptionReminderPolicy(prisma);
  const smtp = await getSmtpConfig();

  const base = {
    ok: true as const,
    smtpEnabled: smtp.enabled,
    policyEnabled: policy.enabled,
    daysBeforeDue: policy.daysBeforeDue,
    checked: 0,
    sent: 0,
    inAppSent: 0,
    skippedNotDue: 0,
    skippedZeroAmount: 0,
    skippedAlreadySent: 0,
    ineligible: 0,
    failed: 0,
  };

  if (!policy.enabled) {
    return base;
  }

  const owners = await prisma.salonOwner.findMany({
    where: {
      billingSubscriptions: { none: {} },
      closureRequestedAt: null,
      userId: { not: null },
    },
    select: {
      id: true,
      userId: true,
      email: true,
      name: true,
      salonName: true,
      createdAt: true,
      selectedPlan: true,
      foundingDiscountApplied: true,
      foundingDiscountPercent: true,
      referralDiscountAmount: true,
      referralCreditBalanceMonths: true,
      ownerSubscriptionNextChargeAt: true,
      ownerSubscriptionPreDueSentForChargeAt: true,
      stripeSubscriptionId: true,
      stripeSubscriptionStatus: true,
      workspaceStanding: true,
    },
  });

  const now = new Date();
  let checked = 0;
  let sent = 0;
  let inAppSent = 0;
  let skippedNotDue = 0;
  const skippedZeroAmount = 0;
  let skippedAlreadySent = 0;
  let ineligible = 0;
  let failed = 0;

  for (const owner of owners) {
    const notice = resolveOwnerPlanDueNotice(owner, now, policy.daysBeforeDue);
    if (!notice) {
      skippedNotDue += 1;
      continue;
    }

    if (notice.isOverdue || notice.daysUntil < 0) {
      skippedNotDue += 1;
      continue;
    }

    const chargeAt = notice.dueAt;
    const daysUntil = notice.daysUntil;
    const alreadySent = Boolean(
      owner.ownerSubscriptionPreDueSentForChargeAt &&
        sameBillingDay(owner.ownerSubscriptionPreDueSentForChargeAt, chargeAt),
    );

    if (daysUntil > policy.daysBeforeDue) {
      skippedNotDue += 1;
      continue;
    }

    if (alreadySent) {
      skippedAlreadySent += 1;
      continue;
    }

    const dayStart = billingDayStart(chargeAt);
    const claimed = await prisma.salonOwner.updateMany({
      where: {
        id: owner.id,
        OR: [
          { ownerSubscriptionPreDueSentForChargeAt: null },
          { ownerSubscriptionPreDueSentForChargeAt: { lt: dayStart } },
          { ownerSubscriptionPreDueSentForChargeAt: { gte: addBillingDays(dayStart, 1) } },
        ],
      },
      data: { ownerSubscriptionPreDueSentForChargeAt: chargeAt },
    });
    if (claimed.count !== 1) {
      skippedAlreadySent += 1;
      continue;
    }

    checked += 1;

    const ownerName = owner.name?.trim() || owner.salonName?.trim() || "there";
    const salonName = owner.salonName?.trim() || ownerName;
    const plan = planLabel(String(owner.selectedPlan));
    const planPrice =
      PLAN_PRICES[owner.selectedPlan as keyof typeof PLAN_PRICES] ?? PLAN_PRICES.GROWTH;
    const dueLabel = formatDueDate(chargeAt);
    const amountLabel = formatUsd(notice.amountUsd);

    let emailOk = false;
    let inAppOk = false;

    const to = owner.email?.trim();
    if (smtp.enabled && to && !isDemoEmail(to)) {
      const result = await sendOwnerSubscriptionPreDueEmail({
        to,
        ownerName,
        salonName,
        planLabel: plan,
        planPriceUsd: planPrice,
        amountUsd: notice.amountUsd,
        dueDate: chargeAt,
        daysUntil,
        ownerId: owner.id,
        customSubject: policy.subject,
        customBody: policy.body,
      });
      emailOk = result.ok;
      if (!result.ok) failed += 1;
    } else if (!to || isDemoEmail(to ?? "")) {
      ineligible += 1;
    }

    if (owner.userId) {
      try {
        await createInAppNotificationAndPush(owner.userId, {
          title: ownerPlanRenewalInAppTitle(daysUntil, notice.isOverdue),
          body: notice.isOverdue
            ? `${salonName}: ${amountLabel} was due ${dueLabel}. Update billing in Settings to keep your workspace active.`
            : `${salonName}: ${amountLabel} renews ${dueLabel}. Review billing in Settings.`,
          href: "/settings?tab=billing",
        });
        inAppOk = true;
        inAppSent += 1;
      } catch {
        failed += 1;
      }
    }

    if (emailOk || inAppOk) {
      if (emailOk) sent += 1;
    } else {
      await prisma.salonOwner.updateMany({
        where: { id: owner.id, ownerSubscriptionPreDueSentForChargeAt: chargeAt },
        data: { ownerSubscriptionPreDueSentForChargeAt: null },
      });
    }
  }

  return {
    ...base,
    checked,
    sent,
    inAppSent,
    skippedNotDue,
    skippedZeroAmount,
    skippedAlreadySent,
    ineligible,
    failed,
  };
}
