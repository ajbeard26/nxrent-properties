import "server-only";
import { randomBytes } from "node:crypto";
import { sendEmail } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { appHref } from "@/lib/site-urls";

function escapeHtml(value: string) {
  return value.replace(/[&<>\"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[character]!);
}

export async function sendTourNoShowRecovery(entryId: string, ownerId: string, opts: { force?: boolean } = {}) {
  const entry = await prisma.waitlistEntry.findFirst({
    where: { id: entryId, ownerId },
    select: {
      id: true,
      name: true,
      email: true,
      tourAt: true,
      tourRecoverySentAt: true,
      tourBookingToken: true,
      owner: { select: { salonName: true, name: true, tourBookingEnabled: true } },
    },
  });
  if (!entry?.tourAt) return { ok: false as const, error: "Scheduled tour not found." };
  if (entry.tourRecoverySentAt && !opts.force) {
    return { ok: true as const, emailed: false, alreadySent: true, bookingUrl: null };
  }

  const now = new Date();
  const token = entry.tourBookingToken ?? randomBytes(24).toString("hex");
  const expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const bookingUrl = appHref(`/tour/${token}`);
  const workspaceName = entry.owner.salonName?.trim() || entry.owner.name?.trim() || "the workspace";

  let emailed = false;
  if (entry.email?.trim()) {
    const result = await sendEmail({
      ownerId,
      to: entry.email.trim(),
      subject: `Let's reschedule your tour at ${workspaceName}`,
      type: "prospect_tour_no_show_recovery",
      text: `Hi ${entry.name}, we missed you at your tour with ${workspaceName}. Choose another time: ${bookingUrl}`,
      html: `<p>Hi ${escapeHtml(entry.name)},</p><p>We missed you at your tour with <strong>${escapeHtml(workspaceName)}</strong>. No problem, you can still choose another time.</p><p><a href="${bookingUrl}">Choose a new tour time</a></p>`,
    });
    emailed = result.ok;
  }

  await prisma.$transaction([
    prisma.salonOwner.update({
      where: { id: ownerId },
      data: { tourBookingEnabled: true },
    }),
    prisma.waitlistEntry.update({
      where: { id: entry.id },
      data: {
        tourStatus: "NO_SHOW",
        tourNoShowAt: now,
        tourRecoverySentAt: now,
        tourBookingToken: token,
        tourBookingExpiresAt: expiresAt,
        followUpAt: now,
        followUpReminderSentAt: null,
      },
    }),
  ]);
  return { ok: true as const, emailed, alreadySent: false, bookingUrl };
}
