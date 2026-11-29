import { prisma } from "@/lib/prisma";
import { sendSupportTicketClosedEmail } from "@/lib/email";
import { removeSupportAttachmentFile } from "@/lib/support-ticket-attachment-storage";

/** Close when the requester has not replied this long after the last staff message. */
const SUPPORT_TICKET_AUTO_CLOSE_MS = 24 * 60 * 60 * 1000;

type SupportTicketCloseReason = "manual" | "auto_no_response";

type TicketWithParties = {
  id: string;
  ticketNumber: string | null;
  subject: string;
  status: string;
  ownerId: string | null;
  tenantId: string | null;
  publicEmail: string | null;
  publicName: string | null;
  owner: { email: string; name: string | null; salonName: string | null } | null;
  tenant: { email: string | null; name: string | null } | null;
};

function resolveSupportTicketRecipient(ticket: TicketWithParties) {
  const email =
    ticket.tenant?.email?.trim() ||
    ticket.owner?.email?.trim() ||
    ticket.publicEmail?.trim() ||
    null;
  const name =
    ticket.tenant?.name?.trim() ||
    ticket.owner?.salonName?.trim() ||
    ticket.owner?.name?.trim() ||
    ticket.publicName?.trim() ||
    "there";
  const ctaHref = ticket.tenantId || ticket.ownerId ? "/support" : null;
  return { email, name, ownerId: ticket.ownerId, ctaHref };
}

const ticketInclude = {
  owner: { select: { email: true, name: true, salonName: true } },
  tenant: { select: { email: true, name: true } },
} as const;

async function notifySupportTicketClosed(
  ticketId: string,
  reason: SupportTicketCloseReason,
): Promise<void> {
  const ticket = await prisma.supportTicket.findUnique({
    where: { id: ticketId },
    include: ticketInclude,
  });
  if (!ticket) return;

  const recipient = resolveSupportTicketRecipient(ticket);
  if (!recipient.email) return;

  const ticketNumber = ticket.ticketNumber ?? ticket.id.slice(0, 8);
  await sendSupportTicketClosedEmail({
    to: recipient.email,
    recipientName: recipient.name,
    ticketId: ticket.id,
    ticketNumber,
    subject: ticket.subject,
    reason,
    ownerId: recipient.ownerId,
    ctaHref: recipient.ctaHref,
  }).catch(() => {});
}

async function removeSupportTicketAttachments(ticketId: string): Promise<void> {
  const attachments = await prisma.supportTicketAttachment.findMany({
    where: { ticketId },
    select: { id: true, mimeType: true },
  });
  await Promise.allSettled(
    attachments.map((attachment) =>
      removeSupportAttachmentFile({
        ticketId,
        attachmentId: attachment.id,
        mimeType: attachment.mimeType,
      }),
    ),
  );
  await prisma.supportTicketAttachment.deleteMany({ where: { ticketId } });
}

/** Sends closed email when status transitions to RESOLVED. */
export async function onSupportTicketResolved(
  ticketId: string,
  previousStatus: string,
  reason: SupportTicketCloseReason = "manual",
): Promise<void> {
  if (previousStatus === "RESOLVED") return;
  await removeSupportTicketAttachments(ticketId);
  await notifySupportTicketClosed(ticketId, reason);
}

export async function autoCloseIdleSupportTickets(): Promise<{
  scanned: number;
  closed: number;
}> {
  const cutoff = new Date(Date.now() - SUPPORT_TICKET_AUTO_CLOSE_MS);

  const tickets = await prisma.supportTicket.findMany({
    where: { status: { in: ["OPEN", "IN_PROGRESS"] } },
    include: {
      replies: {
        where: { isInternal: false },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });

  let closed = 0;
  for (const ticket of tickets) {
    const lastReply = ticket.replies[0];
    if (!lastReply || lastReply.authorRole !== "ADMIN") continue;
    if (lastReply.createdAt > cutoff) continue;

    await prisma.supportTicket.update({
      where: { id: ticket.id },
      data: { status: "RESOLVED" },
    });
    await onSupportTicketResolved(ticket.id, ticket.status, "auto_no_response");
    closed += 1;
  }

  return { scanned: tickets.length, closed };
}
