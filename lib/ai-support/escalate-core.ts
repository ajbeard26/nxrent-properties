import "server-only";
import { prisma } from "@/lib/prisma";
import { assignSupportTicketNumber } from "@/lib/support-ticket-number";
import { notifyAdminSupportInboxNewTicket } from "@/lib/email";
import { notifyDualDelivery } from "@/lib/notify-dual-delivery";
import { getAiSupportConfig } from "@/lib/ai-support/config";
import { AI_TRANSCRIPT_MARKER } from "@/lib/ai-support/transcript";

type EscalateConversationInput = {
  conversationId: string;
  ownerId?: string | null;
  subject?: string;
  detail?: string;
  publicName?: string;
  publicEmail?: string;
};

type EscalateConversationResult =
  | { ok: true; ticketId: string; ticketNumber: string | null }
  | { ok: false; error: string; status: number };

export async function escalateAiConversation(
  input: EscalateConversationInput,
): Promise<EscalateConversationResult> {
  const cfg = await getAiSupportConfig();
  const conversation = await prisma.aiSupportConversation.findUnique({
    where: { id: input.conversationId },
  });
  if (!conversation) return { ok: false, error: "Conversation not found", status: 404 };

  if (conversation.status === "ESCALATED" && conversation.supportTicketId) {
    const existing = await prisma.supportTicket.findUnique({
      where: { id: conversation.supportTicketId },
      select: { id: true, ticketNumber: true },
    });
    if (existing) {
      return { ok: true, ticketId: existing.id, ticketNumber: existing.ticketNumber };
    }
  }

  const messages = await prisma.aiSupportMessage.findMany({
    where: { conversationId: input.conversationId },
    orderBy: { createdAt: "asc" },
    take: 80,
  });
  const customerTurns = messages.filter((m) => m.role === "USER");
  const lastCustomer = customerTurns[customerTurns.length - 1]?.body?.trim() || "";
  const transcript = messages
    .filter((m) => m.role === "USER" || m.role === "ASSISTANT" || m.role === "AGENT")
    .map((m) => `[${m.role}] ${m.body}`)
    .join("\n\n")
    .slice(0, 12000);

  const ownerId = input.ownerId || conversation.ownerId;
  const subject = (input.subject || "AI chat escalation").slice(0, 200);
  const detail = (input.detail || lastCustomer || "").slice(0, 4000);
  const bodyText = [
    detail || "Customer requested human support from the NXRENT Assistant.",
    "",
    AI_TRANSCRIPT_MARKER,
    transcript,
  ].join("\n");

  let ticket;
  if (ownerId) {
    ticket = await prisma.$transaction(async (tx) => {
      const ticketNumber = await assignSupportTicketNumber(tx);
      return tx.supportTicket.create({
        data: {
          ownerId,
          ticketNumber,
          subject,
          body: bodyText,
          category: "OTHER",
          priority: "MEDIUM",
        },
      });
    });
  } else {
    const name = (input.publicName || "Website visitor").slice(0, 120);
    const email = (input.publicEmail || "").trim().toLowerCase().slice(0, 254);
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return {
        ok: false,
        error: "Email is required to escalate when not signed in.",
        status: 400,
      };
    }
    ticket = await prisma.$transaction(async (tx) => {
      const ticketNumber = await assignSupportTicketNumber(tx);
      return tx.supportTicket.create({
        data: {
          ticketNumber,
          publicName: name,
          publicEmail: email,
          subject,
          body: bodyText,
          category: "OTHER",
          priority: "MEDIUM",
          salesLeadStage: "NEW",
          salesLeadUpdatedAt: new Date(),
        },
      });
    });
  }

  await prisma.aiSupportConversation.update({
    where: { id: input.conversationId },
    data: {
      status: "ESCALATED",
      supportTicketId: ticket.id,
      ownerId: ownerId || conversation.ownerId,
      summary: subject,
    },
  });

  await prisma.aiSupportMessage.create({
    data: {
      conversationId: input.conversationId,
      role: "SYSTEM",
      body: `Escalated to support ticket #${ticket.ticketNumber || ticket.id}.`,
      meta: JSON.stringify({ ticketId: ticket.id }),
    },
  });

  for (const message of messages) {
    if (message.role !== "USER" && message.role !== "ASSISTANT" && message.role !== "AGENT") continue;
    const isCustomer = message.role === "USER";
    await prisma.supportTicketReply.create({
      data: {
        ticketId: ticket.id,
        authorRole: isCustomer ? "OWNER" : "ADMIN",
        isInternal: !isCustomer,
        body: message.body.slice(0, 8000),
      },
    });
  }
  await prisma.supportTicketReply.create({
    data: {
      ticketId: ticket.id,
      authorRole: "ADMIN",
      isInternal: true,
      body: `Created from AI conversation ${input.conversationId}. AI config model=${cfg.model}.`,
    },
  });

  void notifyAdminSupportInboxNewTicket({
    ticketId: ticket.id,
    ticketNumber: ticket.ticketNumber!,
    subject,
    category: "OTHER",
    priority: "MEDIUM",
    requesterSummary: ownerId
      ? "Owner escalation (AI chat)"
      : `${ticket.publicName} (${ticket.publicEmail})`,
    messagePreview: detail || subject,
  }).catch(() => {});

  void prisma.user
    .findMany({ where: { role: "ADMIN", isActive: true }, select: { id: true }, take: 50 })
    .then(async (admins) => {
      await Promise.all(
        admins.map((admin) =>
          notifyDualDelivery({
            userId: admin.id,
            inApp: {
              title: "AI chat escalated",
              body: subject,
              href: `/admin/support?ticket=${encodeURIComponent(ticket.id)}`,
            },
          }),
        ),
      );
    })
    .catch(() => {});

  return { ok: true, ticketId: ticket.id, ticketNumber: ticket.ticketNumber };
}
