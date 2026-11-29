import "server-only";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import { notifyDualDelivery } from "@/lib/notify-dual-delivery";
import { resolveWaitlistTourLocation } from "@/lib/waitlist-tour-invite";

const REMINDER_WINDOW_MS = 24 * 60 * 60 * 1000;

function escHtml(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Email prospects ~24h before their scheduled tour; notify owners the morning of. */
export async function sendWaitlistTourReminders(now = new Date()) {
  const windowEnd = new Date(now.getTime() + REMINDER_WINDOW_MS);

  const entries = await prisma.waitlistEntry.findMany({
    where: {
      tourAt: { gte: now, lte: windowEnd },
      OR: [{ tourStatus: null }, { tourStatus: "SCHEDULED" }],
      tourReminderSentAt: null,
      status: { in: ["WAITING", "CONTACTED"] },
      email: { not: null },
      owner: { closureRequestedAt: null },
    },
    select: {
      id: true,
      ownerId: true,
      name: true,
      email: true,
      tourAt: true,
      tourLocation: true,
      owner: {
        select: {
          userId: true,
          email: true,
          name: true,
          salonName: true,
        },
      },
    },
    orderBy: { tourAt: "asc" },
    take: 100,
  });

  let sent = 0;
  let failed = 0;

  for (const entry of entries) {
    if (!entry.email?.trim() || !entry.tourAt) continue;

    try {
      const salonName = entry.owner.salonName?.trim() || entry.owner.name?.trim() || "the salon";
      const tourLocation = await resolveWaitlistTourLocation(entry.ownerId, entry.tourLocation);
      const tourLabel = entry.tourAt.toLocaleString("en-US", {
        weekday: "long",
        month: "long",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });

      await sendEmail({
        ownerId: entry.ownerId,
        to: entry.email.trim(),
        subject: `Reminder: your tour at ${salonName} tomorrow`,
        type: "prospect_tour_reminder",
        html: `
          <p style="font-family:system-ui,sans-serif;font-size:15px;color:#334155;">Hi ${escHtml(entry.name)},</p>
          <p style="font-family:system-ui,sans-serif;font-size:15px;color:#334155;">
            This is a friendly reminder about your upcoming tour at <strong>${escHtml(salonName)}</strong>.
          </p>
          <p style="font-family:system-ui,sans-serif;font-size:16px;font-weight:700;color:#0f172a;">${escHtml(tourLabel)}</p>
          ${tourLocation ? `<p style="font-family:system-ui,sans-serif;font-size:14px;color:#64748b;"><strong>Location:</strong> ${escHtml(tourLocation)}</p>` : ""}
          <p style="font-family:system-ui,sans-serif;font-size:14px;color:#64748b;">Reply to this email if you need to reschedule.</p>
        `,
      });

      await notifyDualDelivery({
        userId: entry.owner.userId,
        ownerId: entry.ownerId,
        inApp: {
          title: "Tour coming up",
          body: `${entry.name} tours ${entry.tourAt.toLocaleDateString("en-US", { month: "short", day: "numeric" })}.`,
          href: "/waitlist",
          kind: "owner_waitlist_tour",
        },
      });

      await prisma.waitlistEntry.update({
        where: { id: entry.id },
        data: { tourReminderSentAt: now },
      });
      sent += 1;
    } catch (error) {
      failed += 1;
      console.error("waitlist tour reminder failed", entry.id, error);
    }
  }

  return { checked: entries.length, sent, failed };
}
