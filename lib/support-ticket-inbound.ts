import type { UserRole } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  extractEmailAddress,
  parseSupportTicketNumberToken,
  supportTicketNumberFromAddress,
  supportTicketNumberFromSubject,
  supportTicketNumberFromText,
} from "@/lib/support-ticket-number";
import { notifyDualDelivery } from "@/lib/notify-dual-delivery";
import { sanitizeSupportTicketIdParam } from "@/lib/support-ticket-query";

export type InboundSupportEmailInput = {
  from: string;
  to?: string | string[];
  /** Envelope / Delivered-To / X-Original-To (Hostinger often keeps plus-tag here only). */
  envelopeTo?: string | string[];
  subject?: string;
  text?: string;
  html?: string;
  inReplyTo?: string;
  references?: string;
  /** RFC Message-ID of this inbound message (dedupe). */
  messageId?: string;
  /** Raw header blob for last-resort ticket-number scan. */
  rawHeaders?: string;
};

type InboundSupportEmailResult =
  | { ok: true; ticketId: string; ticketNumber: string; replyId: string; skipped?: false }
  | { ok: true; skipped: true; reason: string }
  | { ok: false; error: string };

function normalizeEmail(raw: string): string | null {
  return extractEmailAddress(raw);
}

function collectAddresses(to: string | string[] | undefined): string[] {
  if (!to) return [];
  const list = Array.isArray(to) ? to : [to];
  return list.flatMap((line) => line.split(/[,;]/).map((s) => s.trim()).filter(Boolean));
}

function htmlToPlainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<\/div>/gi, "\n")
    .replace(/<\/tr>/gi, "\n")
    .replace(/<\/h[1-6]>/gi, "\n\n")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function extractReplyTextFromEmailBody(raw: string): string {
  let text = raw.replace(/\r\n/g, "\n").trim();
  if (!text) return "";

  const cutMarkers = [
    /\nOn .{10,120}wrote:\s*\n/i,
    /\n-----Original Message-----/i,
    /\n_{5,}\n/,
    /\nFrom:\s*.+@(?:nxrent\.com|gmail\.com|googlemail\.com)\s*\n/i,
    /\nSent from my /i,
  ];
  for (const re of cutMarkers) {
    const m = text.match(re);
    if (m && m.index != null && m.index > 0) {
      text = text.slice(0, m.index).trim();
    }
  }

  const lines = text.split("\n").filter((line) => !line.trimStart().startsWith(">"));
  return lines.join("\n").trim();
}

function ticketIdFromMessageIdHeader(value: string): string | null {
  const m = value.match(/support-([a-z][a-z0-9]{7,34})@/i);
  if (!m) return null;
  return sanitizeSupportTicketIdParam(m[1]) ? m[1] : null;
}

function normalizeMessageId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const m = s.match(/<([^>]+)>/);
  return (m ? m[1] : s).trim().slice(0, 500) || null;
}

async function findTicketByNumber(num: string): Promise<{ id: string; ticketNumber: string } | null> {
  const parsed = parseSupportTicketNumberToken(num);
  if (!parsed) return null;
  const row = await prisma.supportTicket.findFirst({
    where: { ticketNumber: parsed },
    select: { id: true, ticketNumber: true },
  });
  if (row?.ticketNumber) return { id: row.id, ticketNumber: row.ticketNumber };
  return null;
}

async function resolveSupportTicketFromInbound(
  input: InboundSupportEmailInput,
): Promise<{ id: string; ticketNumber: string } | null> {
  const subject = input.subject ?? "";
  const refs = `${input.inReplyTo ?? ""} ${input.references ?? ""}`;

  for (const token of refs.split(/\s+/)) {
    const ticketId = ticketIdFromMessageIdHeader(token);
    if (ticketId) {
      const row = await prisma.supportTicket.findUnique({
        where: { id: ticketId },
        select: { id: true, ticketNumber: true },
      });
      if (row) return { id: row.id, ticketNumber: row.ticketNumber ?? "" };
    }
  }

  const numFromSubject = supportTicketNumberFromSubject(subject) ?? supportTicketNumberFromText(subject);
  if (numFromSubject) {
    const row = await findTicketByNumber(numFromSubject);
    if (row) return row;
  }

  const addrPools = [...collectAddresses(input.to), ...collectAddresses(input.envelopeTo)];
  for (const addr of addrPools) {
    const num = supportTicketNumberFromAddress(addr);
    if (!num) continue;
    const row = await findTicketByNumber(num);
    if (row) return row;
  }

  const headerScan = supportTicketNumberFromText(input.rawHeaders ?? "");
  if (headerScan) {
    const row = await findTicketByNumber(headerScan);
    if (row) return row;
  }

  const fromEmail = normalizeEmail(input.from);
  if (fromEmail) {
    const openForSender = await prisma.supportTicket.findMany({
      where: {
        status: { not: "RESOLVED" },
        OR: [
          { publicEmail: { equals: fromEmail, mode: "insensitive" } },
          { owner: { email: { equals: fromEmail, mode: "insensitive" } } },
          { tenant: { email: { equals: fromEmail, mode: "insensitive" } } },
        ],
      },
      orderBy: { updatedAt: "desc" },
      take: 2,
      select: { id: true, ticketNumber: true },
    });
    if (openForSender.length === 1 && openForSender[0].ticketNumber) {
      return { id: openForSender[0].id, ticketNumber: openForSender[0].ticketNumber };
    }

    // Single recent ticket for this sender (incl. just-closed) — common after auto-close.
    if (openForSender.length === 0) {
      const recent = await prisma.supportTicket.findMany({
        where: {
          updatedAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
          OR: [
            { publicEmail: { equals: fromEmail, mode: "insensitive" } },
            { owner: { email: { equals: fromEmail, mode: "insensitive" } } },
            { tenant: { email: { equals: fromEmail, mode: "insensitive" } } },
          ],
        },
        orderBy: { updatedAt: "desc" },
        take: 2,
        select: { id: true, ticketNumber: true },
      });
      if (recent.length === 1 && recent[0].ticketNumber) {
        return { id: recent[0].id, ticketNumber: recent[0].ticketNumber };
      }
    }
  }

  return null;
}

async function resolveAuthorRole(
  ticket: {
    ownerId: string | null;
    tenantId: string | null;
    publicEmail: string | null;
    owner: { email: string; userId: string | null } | null;
    tenant: { email: string | null; userId: string | null } | null;
  },
  fromEmail: string,
): Promise<{ authorRole: UserRole; authorUserId: string | null }> {
  const admin = await prisma.user.findFirst({
    where: { role: "ADMIN", email: { equals: fromEmail, mode: "insensitive" }, isActive: true },
    select: { id: true },
  });
  if (admin) return { authorRole: "ADMIN", authorUserId: admin.id };

  if (ticket.owner?.email?.toLowerCase() === fromEmail) {
    return { authorRole: "OWNER", authorUserId: ticket.owner.userId };
  }
  if (ticket.tenant?.email?.toLowerCase() === fromEmail) {
    return { authorRole: "TENANT", authorUserId: ticket.tenant.userId };
  }
  if (ticket.publicEmail?.toLowerCase() === fromEmail) {
    return { authorRole: "TENANT", authorUserId: null };
  }

  return { authorRole: "TENANT", authorUserId: null };
}

export async function processInboundSupportEmail(
  input: InboundSupportEmailInput,
): Promise<InboundSupportEmailResult> {
  const fromEmail = normalizeEmail(input.from);
  if (!fromEmail) return { ok: false, error: "Invalid From address" };
  if (/mailer-daemon|postmaster|no-?reply@|bounce@/i.test(fromEmail)) {
    return { ok: true, skipped: true, reason: "system_sender" };
  }

  const messageId = normalizeMessageId(input.messageId);
  if (messageId) {
    const already = await prisma.emailLog.findFirst({
      where: { type: "support_inbound", subject: messageId },
      select: { id: true },
    });
    if (already) {
      return { ok: true, skipped: true, reason: "already_processed" };
    }
  }

  const resolved = await resolveSupportTicketFromInbound(input);
  if (!resolved) {
    return { ok: false, error: "Could not match support ticket from subject, To, or thread headers" };
  }

  const rawPlain =
    (input.text ?? "").trim() ||
    (input.html ? htmlToPlainText(input.html) : "");
  const body = extractReplyTextFromEmailBody(rawPlain);
  if (!body) return { ok: false, error: "Empty reply body" };

  const ticket = await prisma.supportTicket.findUnique({
    where: { id: resolved.id },
    include: {
      owner: { select: { email: true, userId: true, name: true, salonName: true } },
      tenant: { select: { email: true, userId: true, name: true } },
    },
  });
  if (!ticket) return { ok: false, error: "Ticket not found" };

  const recentDup = await prisma.supportTicketReply.findFirst({
    where: {
      ticketId: ticket.id,
      body,
      createdAt: { gte: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000) },
    },
    select: { id: true },
  });
  if (recentDup) {
    if (messageId) {
      await prisma.emailLog
        .create({
          data: {
            to: fromEmail,
            subject: messageId,
            type: "support_inbound",
            status: "duplicate",
            relatedTicketId: ticket.id,
          },
        })
        .catch(() => {});
    }
    return { ok: true, skipped: true, reason: "duplicate" };
  }

  const { authorRole, authorUserId } = await resolveAuthorRole(ticket, fromEmail);

  const reply = await prisma.$transaction(async (tx) => {
    // Always reopen + bump so the queue surfaces the email reply.
    await tx.supportTicket.update({
      where: { id: ticket.id },
      data: {
        status: ticket.status === "IN_PROGRESS" ? "IN_PROGRESS" : "OPEN",
        updatedAt: new Date(),
      },
    });
    return tx.supportTicketReply.create({
      data: {
        ticketId: ticket.id,
        authorUserId,
        authorRole,
        body,
      },
    });
  });

  if (messageId) {
    await prisma.emailLog
      .create({
        data: {
          to: fromEmail,
          subject: messageId,
          type: "support_inbound",
          status: "processed",
          relatedTicketId: ticket.id,
        },
      })
      .catch(() => {});
  }

  if (authorRole !== "ADMIN") {
    const admins = await prisma.user.findMany({
      where: { role: "ADMIN", isActive: true },
      select: { id: true },
      take: 50,
    });
    const label =
      ticket.owner?.salonName ||
      ticket.owner?.name ||
      ticket.tenant?.name ||
      ticket.publicEmail ||
      fromEmail;
    await Promise.all(
      admins.map((admin) =>
        notifyDualDelivery({
          userId: admin.id,
          inApp: {
            title: "Support reply via email",
            body: `${label} · #${resolved.ticketNumber}: ${ticket.subject}`,
            href: `/admin/support/${ticket.id}`,
          },
        }),
      ),
    ).catch(() => {});
  } else if (ticket.owner?.userId) {
    void notifyDualDelivery({
      userId: ticket.owner.userId,
      inApp: {
        title: "Support replied",
        body: ticket.subject,
        href: "/support",
        kind: "owner_support",
      },
    }).catch(() => {});
  } else if (ticket.tenant?.userId) {
    void notifyDualDelivery({
      userId: ticket.tenant.userId,
      inApp: {
        title: "Support replied",
        body: ticket.subject,
        href: "/support",
      },
    }).catch(() => {});
  }

  return {
    ok: true,
    ticketId: ticket.id,
    ticketNumber: resolved.ticketNumber,
    replyId: reply.id,
  };
}
