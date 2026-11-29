import "server-only";
import { sendEmail } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { digitsPhone, dispatchProviderSms, getSmsQuotaSnapshot, type SmsOwnerGate } from "@/lib/sms";
import { appHref } from "@/lib/site-urls";
import { isSmsQuietHours } from "@/lib/zoned-time";

const FOLLOW_UP_STEPS = [
  {
    waitDays: 2,
    subject: (suite: string, _salon: string) => `Still interested in ${suite}?`,
    body: (name: string, suite: string, salon: string, bookingUrl: string | null) => ({
      text: `${name}, just checking in — ${suite} at ${salon} is still available.${bookingUrl ? ` Book a tour: ${bookingUrl}` : " Reply if you'd like details."}`,
      html: `<p>Hi ${name},</p><p>Just checking in — <strong>${suite}</strong> at ${salon} is still available.</p>${bookingUrl ? `<p><a href="${bookingUrl}">Choose a tour time</a></p>` : "<p>Reply if you'd like details.</p>"}`,
      sms: (first: string) =>
        `${first}, ${suite} at ${salon} is still open.${bookingUrl ? ` Tour: ${bookingUrl}` : " Reply for details."} Reply STOP to opt out.`,
    }),
  },
  {
    waitDays: 3,
    subject: (suite: string) => `Quick update on ${suite}`,
    body: (name: string, suite: string, salon: string, bookingUrl: string | null) => ({
      text: `${name}, ${suite} at ${salon} has not been filled yet.${bookingUrl ? ` Grab a tour slot while it is open: ${bookingUrl}` : " Reply to keep your spot on our list."}`,
      html: `<p>Hi ${name},</p><p><strong>${suite}</strong> at ${salon} has not been filled yet.</p>${bookingUrl ? `<p><a href="${bookingUrl}">Book a tour</a></p>` : "<p>Reply to keep your spot on our list.</p>"}`,
      sms: (first: string) =>
        `${first}, ${suite} at ${salon} is still available.${bookingUrl ? ` Book: ${bookingUrl}` : " Reply to stay on the list."} STOP to opt out.`,
    }),
  },
  {
    waitDays: 4,
    subject: (_suite: string, salon: string) => `Last note from ${salon}`,
    body: (name: string, suite: string, salon: string, bookingUrl: string | null) => ({
      text: `${name}, this is our last automated follow-up about ${suite} at ${salon}.${bookingUrl ? ` Tour link: ${bookingUrl}` : " Reply anytime if you are still interested."}`,
      html: `<p>Hi ${name},</p><p>This is our last automated follow-up about <strong>${suite}</strong> at ${salon}.</p>${bookingUrl ? `<p><a href="${bookingUrl}">Book a tour</a></p>` : "<p>Reply anytime if you are still interested.</p>"}`,
      sms: (first: string) =>
        `${first}, last note from ${salon} about ${suite}.${bookingUrl ? ` Tour: ${bookingUrl}` : " Reply if still interested."} STOP to opt out.`,
    }),
  },
] as const;

function plusDays(date: Date, days: number) {
  return new Date(date.getTime() + days * 86_400_000);
}

export async function processProspectFollowUpSequence(now = new Date()) {
  const due = await prisma.waitlistEntry.findMany({
    where: {
      status: { in: ["WAITING", "CONTACTED"] },
      followUpSequencePausedAt: null,
      followUpSequenceNextAt: { lte: now },
      followUpSequenceStartedAt: { not: null },
      owner: { prospectFollowUpEnabled: true, closureRequestedAt: null },
    },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      smsConsentAt: true,
      smsNotificationsEnabled: true,
      followUpSequenceStep: true,
      matchedSuiteId: true,
      tourBookingToken: true,
      tourBookingExpiresAt: true,
      tourBookedByProspectAt: true,
      tourAt: true,
      ownerId: true,
      owner: {
        select: {
          salonName: true,
          name: true,
          tourBookingEnabled: true,
          timeZone: true,
          createdAt: true,
          trialStartedAt: true,
          selectedPlan: true,
          billingInterval: true,
          stripeSubscriptionId: true,
          stripeSubscriptionStatus: true,
          referralCreditRedeemedMonths: true,
          ownerSubscriptionNextChargeAt: true,
          workspaceStanding: true,
          isGuidedSandbox: true,
          sandboxConvertedAt: true,
        },
      },
    },
    take: 80,
    orderBy: { followUpSequenceNextAt: "asc" },
  });

  const quotaByOwner = new Map<string, { ok: boolean; subscribed: boolean }>();
  let sent = 0;
  let skipped = 0;
  let completed = 0;
  let failed = 0;
  let smsSent = 0;

  for (const entry of due) {
    if (entry.tourAt || entry.tourBookedByProspectAt) {
      await prisma.waitlistEntry.update({
        where: { id: entry.id },
        data: { followUpSequenceNextAt: null, followUpSequencePausedAt: now },
      });
      completed += 1;
      continue;
    }

    const hasEmail = Boolean(entry.email?.trim());
    const phoneDigits = digitsPhone(entry.phone);
    const canSms =
      Boolean(phoneDigits) &&
      Boolean(entry.smsConsentAt) &&
      entry.smsNotificationsEnabled !== false;

    if (!hasEmail && !canSms) {
      skipped += 1;
      continue;
    }

    const stepIndex = entry.followUpSequenceStep;
    if (stepIndex >= FOLLOW_UP_STEPS.length) {
      await prisma.waitlistEntry.update({
        where: { id: entry.id },
        data: { followUpSequenceNextAt: null },
      });
      completed += 1;
      continue;
    }

    const claimUntil = new Date(now.getTime() + 15 * 60_000);
    const claim = await prisma.waitlistEntry.updateMany({
      where: {
        id: entry.id,
        followUpSequenceStep: stepIndex,
        followUpSequencePausedAt: null,
        followUpSequenceNextAt: { lte: now },
      },
      data: { followUpSequenceNextAt: claimUntil },
    });
    if (claim.count !== 1) {
      skipped += 1;
      continue;
    }

    const step = FOLLOW_UP_STEPS[stepIndex];
    const matchedSuite = entry.matchedSuiteId
      ? await prisma.suite.findUnique({
          where: { id: entry.matchedSuiteId },
          select: { name: true, location: { select: { name: true } } },
        })
      : null;
    const suiteName = matchedSuite?.name ?? "the suite";
    const locationName = matchedSuite?.location.name ?? "";
    const salonName = entry.owner.salonName?.trim() || entry.owner.name?.trim() || "your salon";
    const tokenOk =
      entry.tourBookingToken &&
      (!entry.tourBookingExpiresAt || entry.tourBookingExpiresAt.getTime() > now.getTime());
    const bookingUrl = tokenOk ? appHref(`/tour/${entry.tourBookingToken}`) : null;
    const suiteLabel = locationName ? `${suiteName} (${locationName})` : suiteName;
    const content = step.body(entry.name, suiteLabel, salonName, bookingUrl);
    const firstName = entry.name.trim().split(/\s+/)[0] || entry.name;

    let channelOk = false;
    if (hasEmail && entry.email) {
      const result = await sendEmail({
        to: entry.email,
        subject: step.subject(suiteName, salonName),
        text: content.text,
        html: `${content.html}<p>${salonName}</p>`,
        type: `vacancy_followup_${stepIndex + 1}`,
        ownerId: entry.ownerId,
      });
      if (result.ok) channelOk = true;
    }

    if (canSms && phoneDigits) {
      let quota = quotaByOwner.get(entry.ownerId);
      if (!quota) {
        const gate: SmsOwnerGate = {
          id: entry.ownerId,
          createdAt: entry.owner.createdAt,
          trialStartedAt: entry.owner.trialStartedAt,
          selectedPlan: entry.owner.selectedPlan,
          billingInterval: entry.owner.billingInterval,
          stripeSubscriptionId: entry.owner.stripeSubscriptionId,
          stripeSubscriptionStatus: entry.owner.stripeSubscriptionStatus,
          referralCreditRedeemedMonths: entry.owner.referralCreditRedeemedMonths,
          ownerSubscriptionNextChargeAt: entry.owner.ownerSubscriptionNextChargeAt,
          workspaceStanding: entry.owner.workspaceStanding,
          timeZone: entry.owner.timeZone,
          isGuidedSandbox: entry.owner.isGuidedSandbox,
          sandboxConvertedAt: entry.owner.sandboxConvertedAt,
        };
        const snapshot = await getSmsQuotaSnapshot(gate);
        quota = { ok: snapshot.mode !== "disabled" && snapshot.remaining > 0, subscribed: snapshot.mode === "subscribed" };
        quotaByOwner.set(entry.ownerId, quota);
      }
      const smsType = `vacancy_followup_sms_${stepIndex + 1}`;
      const smsBody = content.sms(firstName).slice(0, 1600);
      if (quota.ok && isSmsQuietHours(now, entry.owner.timeZone)) {
        await prisma.smsLog.create({
          data: {
            ownerId: entry.ownerId,
            to: phoneDigits,
            type: smsType,
            status: "deferred",
            body: smsBody,
            error: quota.subscribed ? "quiet_hours:quota" : "quiet_hours",
          },
        }).catch(() => {});
        channelOk = true;
        smsSent += 1;
      } else if (quota.ok) {
        const smsResult = await dispatchProviderSms(phoneDigits, smsBody);
        if (smsResult.ok) {
          channelOk = true;
          smsSent += 1;
          await prisma.smsLog.create({
            data: {
              ownerId: entry.ownerId,
              to: phoneDigits,
              type: smsType,
              status: smsResult.status === "queued" ? "queued" : "sent",
              body: smsBody,
              providerMessageId: smsResult.messageId,
              providerStatus: smsResult.status,
            },
          }).catch(() => {});
          if (quota.subscribed) {
            const yearMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
            await prisma.smsUsageMonth.upsert({
              where: { ownerId_yearMonth: { ownerId: entry.ownerId, yearMonth } },
              create: { ownerId: entry.ownerId, yearMonth, sentCount: 1 },
              update: { sentCount: { increment: 1 } },
            }).catch(() => {});
          }
        }
      }
    }

    if (!channelOk) {
      await prisma.waitlistEntry.update({
        where: { id: entry.id },
        data: { followUpSequenceNextAt: now },
      }).catch(() => {});
      failed += 1;
      continue;
    }

    const nextStep = stepIndex + 1;
    const next = FOLLOW_UP_STEPS[nextStep];
    await prisma.waitlistEntry.update({
      where: { id: entry.id },
      data: {
        followUpSequenceStep: nextStep,
        followUpSequenceNextAt: next ? plusDays(now, next.waitDays) : null,
        status: "CONTACTED",
      },
    });
    sent += 1;
    if (!next) completed += 1;
  }

  return { due: due.length, sent, skipped, completed, failed, smsSent };
}
