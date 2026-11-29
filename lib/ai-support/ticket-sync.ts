import "server-only";
import { prisma } from "@/lib/prisma";
import { sendSupportReplyEmail } from "@/lib/email";
import { createInAppNotificationAndPush } from "@/lib/notify-user-mobile";

async function aiMessageAlreadyMirrored(ticketReplyId: string): Promise<boolean> {
  const hit = await prisma.aiSupportMessage.findFirst({
    where: {
      meta: { contains: ticketReplyId },
    },
    select: { id: true },
  });
  return Boolean(hit);
}

/** Public admin ticket reply → linked AI chats (as AGENT). */
export async function mirrorTicketReplyToAiChat(opts: {
  ticketId: string;
  replyBody: string;
  ticketReplyId: string;
  adminUserId?: string;
  role?: "AGENT" | "USER";
}): Promise<void> {
  if (await aiMessageAlreadyMirrored(opts.ticketReplyId)) return;

  const conversations = await prisma.aiSupportConversation.findMany({
    where: { supportTicketId: opts.ticketId },
    select: { id: true },
    take: 8,
  });
  if (!conversations.length) return;

  const role = opts.role || "AGENT";
  const meta = JSON.stringify({
    mirroredFrom: "ticket_reply",
    ticketReplyId: opts.ticketReplyId,
    adminUserId: opts.adminUserId || null,
  });

  await Promise.all(
    conversations.map(async (c) => {
      await prisma.aiSupportMessage.create({
        data: {
          conversationId: c.id,
          role,
          body: opts.replyBody,
          meta,
        },
      });
      await prisma.aiSupportConversation.update({
        where: { id: c.id },
        data: {
          status: role === "AGENT" ? "HUMAN_ACTIVE" : "ESCALATED",
          updatedAt: new Date(),
        },
      });
    }),
  );
}

/** AI agent chat reply → linked support ticket (+ customer email/push). */
export async function mirrorAiAgentReplyToTicket(opts: {
  conversationId: string;
  supportTicketId: string | null | undefined;
  replyBody: string;
  adminUserId: string;
  aiMessageId: string;
}): Promise<{ ticketReplyId: string | null }> {
  if (!opts.supportTicketId) return { ticketReplyId: null };

  const ticket = await prisma.supportTicket.findUnique({
    where: { id: opts.supportTicketId },
    select: {
      id: true,
      ticketNumber: true,
      subject: true,
      status: true,
      ownerId: true,
      tenantId: true,
      publicEmail: true,
      publicName: true,
      owner: { select: { name: true, email: true, userId: true } },
      tenant: { select: { name: true, email: true, userId: true } },
    },
  });
  if (!ticket) return { ticketReplyId: null };

  if (ticket.status === "RESOLVED") {
    await prisma.supportTicket.update({
      where: { id: ticket.id },
      data: { status: "OPEN" },
    });
  }

  const reply = await prisma.supportTicketReply.create({
    data: {
      ticketId: ticket.id,
      authorUserId: opts.adminUserId,
      authorRole: "ADMIN",
      body: opts.replyBody,
      isInternal: false,
    },
  });

  await prisma.aiSupportMessage.update({
    where: { id: opts.aiMessageId },
    data: {
      meta: JSON.stringify({
        adminUserId: opts.adminUserId,
        action: "send_reply",
        ticketReplyId: reply.id,
        mirroredTo: "ticket",
      }),
    },
  });

  const recipientEmail =
    ticket.tenant?.email ?? ticket.owner?.email ?? ticket.publicEmail ?? null;
  const recipientName =
    ticket.tenant?.name ?? ticket.owner?.name ?? ticket.publicName ?? "there";
  const ticketNumber = ticket.ticketNumber ?? ticket.id.slice(0, 8);

  if (recipientEmail) {
    void sendSupportReplyEmail({
      to: recipientEmail,
      recipientName,
      ticketId: ticket.id,
      ticketNumber,
      subject: ticket.subject,
      replyBody: opts.replyBody,
      authorRole: "ADMIN",
      ctaHref: ticket.tenantId || ticket.ownerId ? "/support" : null,
      ctaLabel: ticket.tenantId || ticket.ownerId ? "View ticket" : null,
      ownerId: ticket.ownerId,
    });
  }

  const recipientUserId = ticket.tenant?.userId ?? ticket.owner?.userId ?? null;
  if (recipientUserId) {
    void createInAppNotificationAndPush(recipientUserId, {
      title: "Support replied",
      body: ticket.subject,
      href: "/support",
      kind: "owner_support",
    });
  }

  return { ticketReplyId: reply.id };
}

/** Chat user message during escalated/human thread → owner ticket reply. */
export async function mirrorAiUserMessageToTicket(opts: {
  supportTicketId: string | null | undefined;
  body: string;
  authorUserId?: string | null;
  authorRole?: "OWNER" | "TENANT";
}): Promise<{ ticketReplyId: string | null }> {
  if (!opts.supportTicketId) return { ticketReplyId: null };

  const ticket = await prisma.supportTicket.findUnique({
    where: { id: opts.supportTicketId },
    select: { id: true, status: true },
  });
  if (!ticket) return { ticketReplyId: null };

  if (ticket.status === "RESOLVED") {
    await prisma.supportTicket.update({
      where: { id: ticket.id },
      data: { status: "OPEN" },
    });
  }

  const reply = await prisma.supportTicketReply.create({
    data: {
      ticketId: ticket.id,
      authorUserId: opts.authorUserId || undefined,
      authorRole: opts.authorRole || "OWNER",
      body: opts.body,
      isInternal: false,
    },
  });

  return { ticketReplyId: reply.id };
}
