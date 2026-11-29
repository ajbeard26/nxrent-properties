import { randomBytes } from "node:crypto";
import { sendEmail } from "@/lib/email";
import { canUseWaitlist, normalizePlan } from "@/lib/plans";
import { prisma } from "@/lib/prisma";
import { appHref } from "@/lib/site-urls";
import { scoreVacancyMatch } from "@/lib/vacancy-match";

const DAY_MS = 86_400_000;

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  })[character] ?? character);
}

export async function processVacancyAutoMatches() {
  const owners = await prisma.salonOwner.findMany({
    where: { vacancyMatchingEnabled: true, vacancyAutoSendEnabled: true, closureRequestedAt: null },
    select: {
      id: true,
      name: true,
      salonName: true,
      selectedPlan: true,
      prospectFollowUpEnabled: true,
      tourBookingEnabled: true,
    },
    take: 250,
  });

  let sent = 0;
  let skipped = 0;
  const errors: string[] = [];

  for (const owner of owners) {
    if (!canUseWaitlist(normalizePlan(String(owner.selectedPlan)))) continue;
    const [vacancies, prospects] = await Promise.all([
      prisma.suite.findMany({
        where: { location: { ownerId: owner.id }, tenants: { none: { status: { in: ["ACTIVE", "PAST_DUE"] } } } },
        select: { id: true, name: true, locationId: true, publicListingPrice: true, publicListingAvailableAt: true, location: { select: { name: true } } },
        take: 50,
      }),
      prisma.waitlistEntry.findMany({
        where: {
          ownerId: owner.id,
          status: { in: ["WAITING", "CONTACTED"] },
          email: { not: null },
          vacancyInviteSentAt: null,
          OR: [
            { applicationStage: null },
            { applicationStage: { notIn: ["DECLINED", "WITHDRAWN", "CONVERTED"] } },
          ],
        },
        orderBy: { createdAt: "asc" },
        take: 100,
      }),
    ]);

    const used = new Set<string>();
    for (const suite of vacancies) {
      if (sent >= 100) break;
      const ranked = prospects
        .filter((entry) => !used.has(entry.id))
        .map((entry) => ({
          entry,
          ...scoreVacancyMatch(
            { suitePreference: entry.suitePreference, desiredStart: entry.desiredStart, monthlyBudget: entry.applicationMonthlyBudget, locationId: entry.applicationLocationId },
            { id: suite.id, name: suite.name, locationId: suite.locationId, locationName: suite.location.name, price: suite.publicListingPrice, availableAt: suite.publicListingAvailableAt },
          ),
        }))
        .sort((a, b) => b.score - a.score)[0];
      if (!ranked?.entry.email) continue;

      const token = ranked.entry.tourBookingToken ?? randomBytes(24).toString("hex");
      const bookingUrl = appHref(`/tour/${token}`);
      const workspaceName = owner.salonName?.trim() || owner.name?.trim() || "Your workspace";
      const safeName = escapeHtml(ranked.entry.name);
      const safeSuite = escapeHtml(suite.name);
      const safeLocation = escapeHtml(suite.location.name);
      const safeWorkspace = escapeHtml(workspaceName);
      const claimed = await prisma.waitlistEntry.updateMany({
        where: { id: ranked.entry.id, vacancyInviteSentAt: null },
        data: { vacancyInviteSentAt: new Date() },
      });
      if (claimed.count !== 1) {
        skipped += 1;
        continue;
      }

      const result = await sendEmail({
        to: ranked.entry.email,
        subject: `${suite.name} is available at ${workspaceName}`,
        text: `Hi ${ranked.entry.name}, ${suite.name} at ${suite.location.name} is available. Choose a tour time: ${bookingUrl}`,
        html: `<p>Hi ${safeName},</p><p><strong>${safeSuite}</strong> at ${safeLocation} is now available at ${safeWorkspace}.</p><p><a href="${bookingUrl}">Choose a tour time</a></p>`,
        type: "vacancy_match_auto",
        ownerId: owner.id,
      });
      if (!result.ok) {
        await prisma.waitlistEntry.update({
          where: { id: ranked.entry.id },
          data: { vacancyInviteSentAt: null },
        }).catch(() => {});
        errors.push(`${owner.id}:${ranked.entry.id}`);
        continue;
      }

      const now = new Date();
      await prisma.$transaction([
        prisma.salonOwner.update({
          where: { id: owner.id },
          data: { tourBookingEnabled: true },
        }),
        prisma.waitlistEntry.update({
          where: { id: ranked.entry.id },
          data: {
            status: "CONTACTED",
            matchedSuiteId: suite.id,
            matchScore: ranked.score,
            matchReasons: ranked.reasons,
            vacancyInviteSentAt: now,
            followUpSequenceStep: 0,
            followUpSequenceStartedAt: owner.prospectFollowUpEnabled ? now : null,
            followUpSequenceNextAt: owner.prospectFollowUpEnabled ? new Date(now.getTime() + 2 * DAY_MS) : null,
            followUpSequencePausedAt: null,
            tourBookingToken: token,
            tourBookingExpiresAt: new Date(now.getTime() + 30 * DAY_MS),
          },
        }),
      ]);
      used.add(ranked.entry.id);
      sent += 1;
    }
    skipped += Math.max(0, vacancies.length - used.size);
  }

  return { success: true, owners: owners.length, sent, skipped, errors: errors.length };
}
