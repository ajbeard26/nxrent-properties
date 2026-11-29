import "server-only";

import type { SalesMeetingBookingSource } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  createInstantTeamsMeeting,
  createTeamsOnlineMeeting,
  getMicrosoftGraphMeetingConfig,
} from "@/lib/microsoft-graph-meetings";
import {
  resolveSalesMeetingSettings,
  type SalesMeetingSettings,
} from "@/lib/sales-meeting-settings";
import { listOpenSalesMeetingSlots, slotFitsSettings } from "@/lib/sales-meeting-slots";
import { sendSalesMeetingBookedEmails } from "@/lib/email";
import { getConfiguredAppBaseUrl } from "@/lib/workspace-domain";

type BookSalesMeetingInput = {
  guestName: string;
  guestEmail: string;
  guestPhone?: string | null;
  notes?: string | null;
  startAt: Date;
  endAt?: Date | null;
  source: SalesMeetingBookingSource;
  supportTicketId?: string | null;
  supportTicketNumber?: string | null;
  growthLeadId?: string | null;
  createdByAdminId?: string | null;
  skipEmail?: boolean;
};

function meetingTitle(settings: SalesMeetingSettings, guestName: string): string {
  return settings.titleTemplate.replace(/\{guestName\}/gi, guestName).slice(0, 200);
}

async function resolveTicketId(opts: {
  supportTicketId?: string | null;
  supportTicketNumber?: string | null;
}): Promise<string | null> {
  if (opts.supportTicketId) {
    const row = await prisma.supportTicket.findUnique({
      where: { id: opts.supportTicketId },
      select: { id: true },
    });
    return row?.id ?? null;
  }
  const num = (opts.supportTicketNumber || "").trim();
  if (!num) return null;
  const row = await prisma.supportTicket.findFirst({
    where: { ticketNumber: num },
    select: { id: true },
  });
  return row?.id ?? null;
}

export async function attachTeamsToBooking(bookingId: string): Promise<{
  ok: boolean;
  joinUrl?: string | null;
  error?: string;
}> {
  const booking = await prisma.salesMeetingBooking.findUnique({ where: { id: bookingId } });
  if (!booking) return { ok: false, error: "Booking not found" };
  if (booking.teamsJoinUrl) return { ok: true, joinUrl: booking.teamsJoinUrl };

  const settings = await resolveSalesMeetingSettings();
  const graph = await getMicrosoftGraphMeetingConfig();
  if (!graph.configured) {
    return { ok: false, error: `Graph not configured (missing ${graph.missing.join(", ")})` };
  }

  try {
    const teams = await createTeamsOnlineMeeting({
      subject: meetingTitle(settings, booking.guestName),
      startAt: booking.startAt,
      endAt: booking.endAt,
      guestEmail: booking.guestEmail,
      guestName: booking.guestName,
      timezone: booking.timezone,
      organizerOverride: settings.graphOrganizer || settings.organizerUserId || null,
    });
    await prisma.salesMeetingBooking.update({
      where: { id: booking.id },
      data: { teamsJoinUrl: teams.joinUrl, teamsMeetingId: teams.meetingId || null },
    });
    return { ok: true, joinUrl: teams.joinUrl };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Teams create failed" };
  }
}

export async function bookSalesMeeting(input: BookSalesMeetingInput) {
  const settings = await resolveSalesMeetingSettings();
  if (input.source === "PUBLIC" && !settings.publicEnabled) {
    throw new Error("Public booking is turned off");
  }

  const guestName = input.guestName.trim().slice(0, 160);
  const guestEmail = input.guestEmail.trim().toLowerCase().slice(0, 320);
  if (!guestName || !guestEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guestEmail)) {
    throw new Error("Valid name and email are required");
  }

  const startAt = input.startAt;
  const endAt =
    input.endAt ?? new Date(startAt.getTime() + settings.durationMinutes * 60_000);

  if (input.source !== "ADMIN_INSTANT") {
    if (!slotFitsSettings(settings, startAt, endAt)) {
      throw new Error("That time is outside available hours");
    }
    const open = await listOpenSalesMeetingSlots({
      settings,
      from: new Date(startAt.getTime() - 60_000),
      to: new Date(endAt.getTime() + 60_000),
    });
    const ok = open.some(
      (s) => Math.abs(new Date(s.startAt).getTime() - startAt.getTime()) < 60_000,
    );
    if (!ok) {
      throw new Error("That slot is no longer available");
    }
  }

  const ticketId = await resolveTicketId({
    supportTicketId: input.supportTicketId,
    supportTicketNumber: input.supportTicketNumber,
  });

  let teamsJoinUrl: string | null = null;
  let teamsMeetingId: string | null = null;
  const graph = await getMicrosoftGraphMeetingConfig();
  if (graph.configured) {
    try {
      const teams = await createTeamsOnlineMeeting({
        subject: meetingTitle(settings, guestName),
        startAt,
        endAt,
        guestEmail,
        guestName,
        timezone: settings.timezone,
        organizerOverride: settings.graphOrganizer || settings.organizerUserId || null,
      });
      teamsJoinUrl = teams.joinUrl;
      teamsMeetingId = teams.meetingId || null;
    } catch {
      /* booking still saved; admin can retry */
    }
  }

  const booking = await prisma.$transaction(async (tx) => {
    const conflict = await tx.salesMeetingBooking.findFirst({
      where: {
        status: "BOOKED",
        startAt: { lt: endAt },
        endAt: { gt: startAt },
      },
      select: { id: true },
    });
    if (conflict && input.source !== "ADMIN_INSTANT") {
      throw new Error("That slot was just taken");
    }

    const row = await tx.salesMeetingBooking.create({
      data: {
        startAt,
        endAt,
        timezone: settings.timezone,
        guestName,
        guestEmail,
        guestPhone: input.guestPhone?.trim().slice(0, 40) || null,
        notes: input.notes?.trim().slice(0, 2000) || null,
        status: "BOOKED",
        source: input.source,
        teamsJoinUrl,
        teamsMeetingId,
        supportTicketId: ticketId,
        growthLeadId: input.growthLeadId || null,
        createdByAdminId: input.createdByAdminId || null,
      },
    });

    if (ticketId) {
      await tx.supportTicket.update({
        where: { id: ticketId },
        data: {
          salesLeadStage: "CALL_BOOKED",
          salesLeadUpdatedAt: new Date(),
          status: "OPEN",
        },
      });
    }

    return row;
  });

  if (!input.skipEmail) {
    void sendSalesMeetingBookedEmails({
      guestName: booking.guestName,
      guestEmail: booking.guestEmail,
      startAt: booking.startAt,
      endAt: booking.endAt,
      timezone: booking.timezone,
      teamsJoinUrl: booking.teamsJoinUrl,
      bookingId: booking.id,
      manageUrl: `${getConfiguredAppBaseUrl().replace(/\/$/, "")}/admin/meetings`,
    }).catch(() => {});
  }

  return booking;
}

export async function startInstantSalesMeeting(opts: {
  adminUserId: string;
  guestName?: string | null;
  guestEmail?: string | null;
}) {
  const settings = await resolveSalesMeetingSettings();
  const graph = await getMicrosoftGraphMeetingConfig();
  const startAt = new Date();
  const endAt = new Date(Date.now() + settings.durationMinutes * 60_000);
  const guestName = (opts.guestName || "Quick call").trim().slice(0, 160);
  const guestEmail = (opts.guestEmail || graph.organizer || "staff@nxrent.com")
    .trim()
    .toLowerCase()
    .slice(0, 320);

  let teamsJoinUrl: string | null = null;
  let teamsMeetingId: string | null = null;
  if (graph.configured) {
    const teams = await createInstantTeamsMeeting({
      subject: meetingTitle(settings, guestName),
      organizerOverride: settings.graphOrganizer || settings.organizerUserId || null,
    });
    teamsJoinUrl = teams.joinUrl;
    teamsMeetingId = teams.meetingId || null;
  }

  return prisma.salesMeetingBooking.create({
    data: {
      startAt,
      endAt,
      timezone: settings.timezone,
      guestName,
      guestEmail,
      status: "BOOKED",
      source: "ADMIN_INSTANT",
      teamsJoinUrl,
      teamsMeetingId,
      createdByAdminId: opts.adminUserId,
    },
  });
}

export function buildPublicBookUrl(opts?: {
  email?: string | null;
  ticketNumber?: string | null;
  origin?: string | null;
}): string {
  const origin = (opts?.origin || getConfiguredAppBaseUrl()).replace(/\/$/, "");
  const params = new URLSearchParams();
  const email = (opts?.email || "").trim().toLowerCase();
  const ticket = (opts?.ticketNumber || "").trim();
  if (email) params.set("email", email);
  if (ticket) params.set("ticket", ticket);
  const q = params.toString();
  return q ? `${origin}/book?${q}` : `${origin}/book`;
}
