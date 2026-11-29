import "server-only";
import { prisma } from "@/lib/prisma";
import { sendTourInvitationEmail } from "@/lib/email";
import { buildGoogleCalendarTourUrl, buildTourIcsBuffer } from "@/lib/ics-tour-event";

type WaitlistTourInviteResult =
  | { ok: true; emailed: boolean; googleCalendarUrl: string }
  | { ok: false; error: string };

import { buildPublicLocationLines } from "@/lib/location-display";

function formatLocationLine(loc: {
  name: string;
  address: string | null;
  city: string | null;
  state: string | null;
  zipCode: string | null;
  phone?: string | null;
}): string {
  const lines = buildPublicLocationLines(loc);
  const detail = lines.join(", ").trim();
  return detail ? `${loc.name} — ${detail}` : loc.name;
}

/** Resolve tour location: entry override → owner primary location → salon name. */
export async function resolveWaitlistTourLocation(ownerId: string, tourLocationOverride: string | null) {
  if (tourLocationOverride?.trim()) return tourLocationOverride.trim();

  const loc = await prisma.location.findFirst({
    where: { ownerId },
    orderBy: { createdAt: "asc" },
    select: { name: true, address: true, city: true, state: true, zipCode: true, phone: true },
  });
  if (loc) return formatLocationLine(loc);

  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: { salonName: true, name: true },
  });
  return owner?.salonName?.trim() || owner?.name?.trim() || "Salon location";
}

export async function sendWaitlistTourInviteForEntry(
  entryId: string,
  ownerId: string,
  opts: { resend?: boolean } = {},
): Promise<WaitlistTourInviteResult> {
  const entry = await prisma.waitlistEntry.findFirst({
    where: { id: entryId, ownerId },
  });
  if (!entry) return { ok: false, error: "Entry not found" };
  if (!entry.email?.trim()) return { ok: false, error: "This prospect has no email address." };
  if (!entry.tourAt) return { ok: false, error: "No tour date is set for this prospect." };
  if (entry.tourInviteSentAt && !opts.resend) {
    return { ok: false, error: "Tour invitation was already sent. Use resend to send again." };
  }

  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: { name: true, salonName: true, email: true },
  });
  if (!owner) return { ok: false, error: "Owner workspace not found" };

  const salonName = owner.salonName?.trim() || owner.name?.trim() || "the salon";
  const tourLocation = await resolveWaitlistTourLocation(ownerId, entry.tourLocation);

  const icsInput = {
    uid: `nxrent-tour-${entry.id}@nxrent.com`,
    title: `Suite tour — ${salonName}`,
    description: `Tour scheduled with ${salonName}. Contact ${owner.email || "the salon"} if you need to reschedule.`,
    location: tourLocation,
    startsAt: entry.tourAt,
    organizerEmail: owner.email,
  };

  const googleCalendarUrl = buildGoogleCalendarTourUrl(icsInput);
  const icsBuffer = buildTourIcsBuffer(icsInput);

  const mail = await sendTourInvitationEmail({
    to: entry.email.trim(),
    prospectName: entry.name,
    salonName,
    tourAt: entry.tourAt,
    tourLocation,
    ownerEmail: owner.email ?? undefined,
    ownerId,
    googleCalendarUrl,
    icsAttachment: icsBuffer,
  });

  if (!mail.ok) {
    return { ok: false, error: mail.error || "Failed to send tour invitation email." };
  }

  await prisma.waitlistEntry.update({
    where: { id: entry.id },
    data: {
      tourInviteSentAt: new Date(),
      tourReminderSentAt: null,
      status: entry.status === "WAITING" ? "CONTACTED" : entry.status,
    },
  });

  return { ok: true, emailed: true, googleCalendarUrl };
}
