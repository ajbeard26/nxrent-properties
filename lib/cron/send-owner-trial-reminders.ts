import { prisma } from "@/lib/prisma";
import { sendOwnerBillingTrialEmail, getSmtpConfig } from "@/lib/email";
import { isDemoEmail } from "@/lib/demo-sandbox";
import { isOwnerWithinBillingTrial, ownerBillingTrialEndsAt } from "@/lib/owner-subscription-next-charge";
import { PLAN_PRICES } from "@/lib/referral-constants";

function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

function planLabel(plan: string): string {
  const names: Record<string, string> = { SOLO: "Starter", GROWTH: "Growth", SCALE: "Scale" };
  const price = PLAN_PRICES[plan as keyof typeof PLAN_PRICES];
  if (!price || !names[plan]) return plan;
  return `${names[plan]} · $${price}/mo`;
}

type SendOwnerTrialRemindersResult = {
  ok: true;
  smtpEnabled: boolean;
  /** Rows where we attempted to send at least one reminder type. */
  processed: number;
  sent3d: number;
  sent1d: number;
  sentEnded: number;
  /** Demo sandbox or missing email. */
  ineligible: number;
  /** In trial or post-trial, but no reminder milestone today (or already sent for that milestone). */
  noReminderDue: number;
  failed: number;
};

/**
 * Daily: email owners around workspace billing trial end (3 days before, 1 day before, once after end).
 * Uses the same trial anchor as billing (`ownerBillingTrialEndsAt`). Skips demo sandboxes.
 * Requires SMTP enabled in SystemConfig (same pattern as weekly digest).
 */
export async function sendOwnerTrialReminders(): Promise<SendOwnerTrialRemindersResult> {
  const smtp = await getSmtpConfig();
  if (!smtp.enabled) {
    return {
      ok: true,
      smtpEnabled: false,
      processed: 0,
      sent3d: 0,
      sent1d: 0,
      sentEnded: 0,
      ineligible: 0,
      noReminderDue: 0,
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
      selectedPlan: true,
      billingTrialEmail3dSentAt: true,
      billingTrialEmail1dSentAt: true,
      billingTrialEndedEmailSentAt: true,
    },
  });

  const now = new Date();
  let processed = 0;
  let sent3d = 0;
  let sent1d = 0;
  let sentEnded = 0;
  let ineligible = 0;
  let noReminderDue = 0;
  let failed = 0;

  for (const owner of owners) {
    const to = owner.email?.trim();
    if (!to || isDemoEmail(to)) {
      ineligible += 1;
      continue;
    }

    const trialEnd = ownerBillingTrialEndsAt(owner.createdAt);
    const inTrial = isOwnerWithinBillingTrial(owner.createdAt, now);
    const remind3Target = addDays(trialEnd, -3);
    const remind1Target = addDays(trialEnd, -1);

    // Use due-window checks instead of exact-date checks so reminders still send
    // if cron runs late or misses a specific calendar day.
    const is3dDay = inTrial && now >= remind3Target && !owner.billingTrialEmail3dSentAt;
    const is1dDay = inTrial && now >= remind1Target && !owner.billingTrialEmail1dSentAt;
    const sendEnded = !inTrial && now >= trialEnd && !owner.billingTrialEndedEmailSentAt;

    if (!is3dDay && !is1dDay && !sendEnded) {
      noReminderDue += 1;
      continue;
    }

    processed += 1;
    const ownerName = owner.name?.trim() || owner.salonName?.trim() || to;
    const salonName = owner.salonName?.trim() || ownerName;
    const plan = planLabel(owner.selectedPlan);

    // Prioritize the tighter reminder when both are due.
    if (is1dDay) {
      const r = await sendOwnerBillingTrialEmail({
        to,
        variant: "1d",
        ownerName,
        salonName,
        planLabel: plan,
        trialEndsAt: trialEnd,
        ownerId: owner.id,
      });
      if (r.ok) {
        sent1d += 1;
        await prisma.salonOwner.update({
          where: { id: owner.id },
          data: { billingTrialEmail1dSentAt: new Date() },
        });
      } else {
        failed += 1;
      }
      continue;
    }

    if (is3dDay) {
      const r = await sendOwnerBillingTrialEmail({
        to,
        variant: "3d",
        ownerName,
        salonName,
        planLabel: plan,
        trialEndsAt: trialEnd,
        ownerId: owner.id,
      });
      if (r.ok) {
        sent3d += 1;
        await prisma.salonOwner.update({
          where: { id: owner.id },
          data: { billingTrialEmail3dSentAt: new Date() },
        });
      } else {
        failed += 1;
      }
      continue;
    }

    if (sendEnded) {
      const r = await sendOwnerBillingTrialEmail({
        to,
        variant: "ended",
        ownerName,
        salonName,
        planLabel: plan,
        trialEndsAt: trialEnd,
        ownerId: owner.id,
      });
      if (r.ok) {
        sentEnded += 1;
        await prisma.salonOwner.update({
          where: { id: owner.id },
          data: { billingTrialEndedEmailSentAt: new Date() },
        });
      } else {
        failed += 1;
      }
    }
  }

  return {
    ok: true,
    smtpEnabled: true,
    processed,
    sent3d,
    sent1d,
    sentEnded,
    ineligible,
    noReminderDue,
    failed,
  };
}
