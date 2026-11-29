import {
  SupportTicketPriority,
  SupportTicketStatus,
  type Prisma,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

const SLA_TARGET_HOURS: Record<SupportTicketPriority, number> = {
  [SupportTicketPriority.URGENT]: 1,
  [SupportTicketPriority.HIGH]: 4,
  [SupportTicketPriority.MEDIUM]: 12,
  [SupportTicketPriority.LOW]: 24,
};

function compactDuration(milliseconds: number) {
  const minutes = Math.max(1, Math.round(Math.abs(milliseconds) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

function adminSupportTicketSlaBadges(ticket: {
  status: SupportTicketStatus;
  priority: SupportTicketPriority;
  createdAt: Date;
  replies: { authorRole: string; createdAt: Date; isInternal?: boolean }[];
}) {
  if (ticket.status === SupportTicketStatus.RESOLVED) return [];
  const badges: { label: string; tone: "rose" | "amber" | "slate" }[] = [];
  const publicReplies = ticket.replies.filter((reply) => !reply.isInternal);
  const lastEvent = publicReplies[publicReplies.length - 1] ?? null;
  const waitingOnOwner = lastEvent?.authorRole === "ADMIN";
  const timerStartedAt = lastEvent?.createdAt ?? ticket.createdAt;
  const elapsedMs = Date.now() - timerStartedAt.getTime();

  if (ticket.priority === SupportTicketPriority.URGENT) {
    badges.push({ label: "Urgent open", tone: "rose" });
  }

  if (waitingOnOwner) {
    badges.push({
      label: `Waiting on owner ${compactDuration(elapsedMs)}`,
      tone: elapsedMs >= 24 * 60 * 60 * 1000 ? "amber" : "slate",
    });
    return badges;
  }

  const targetMs = SLA_TARGET_HOURS[ticket.priority] * 60 * 60 * 1000;
  const remainingMs = targetMs - elapsedMs;
  badges.push(
    remainingMs <= 0
      ? { label: `SLA overdue ${compactDuration(remainingMs)}`, tone: "rose" }
      : {
          label: `Reply due in ${compactDuration(remainingMs)}`,
          tone: remainingMs <= 60 * 60 * 1000 ? "amber" : "slate",
        },
  );

  return badges;
}

export const adminSupportTicketInclude = {
  tenant: {
    include: {
      location: true,
      suite: true,
      user: true,
    },
  },
  owner: {
    include: {
      user: true,
    },
  },
  assignedAdminUser: {
    select: {
      id: true,
      name: true,
      email: true,
    },
  },
  attachments: { orderBy: { createdAt: "asc" as const } },
  replies: {
    include: {
      author: {
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
        },
      },
      attachments: { orderBy: { createdAt: "asc" as const } },
    },
    orderBy: { createdAt: "asc" as const },
  },
} satisfies Prisma.SupportTicketInclude;

type AdminSupportTicketRecord = Prisma.SupportTicketGetPayload<{
  include: typeof adminSupportTicketInclude;
}>;

type AdminSupportCustomerContext = {
  accountType: "Owner" | "Renter" | "Sales lead";
  roles: string[];
  planLabel: string | null;
  subscriptionStatus: string | null;
  accountCreatedAt: string | null;
  salonName: string | null;
  openTicketCount: number;
  totalTicketCount: number;
  profileHref: string | null;
};

type AdminSupportRelatedTicket = {
  id: string;
  ticketNumber: string;
  subject: string;
  status: SupportTicketStatus;
  updatedAt: string;
};

function planLabel(tier: string | null | undefined) {
  if (!tier) return null;
  return tier.charAt(0) + tier.slice(1).toLowerCase();
}

function subscriptionLabel(status: string | null | undefined) {
  if (!status) return null;
  return status.replace(/_/g, " ");
}

export function serializeAdminSupportTicket(ticket: AdminSupportTicketRecord) {
  const requesterType = ticket.ownerId ? "OWNER" : ticket.tenantId ? "TENANT" : "PUBLIC";
  const assignee = ticket.assignedAdminUser
    ? {
        id: ticket.assignedAdminUser.id,
        name: ticket.assignedAdminUser.name,
        email: ticket.assignedAdminUser.email,
        label:
          ticket.assignedAdminUser.name?.trim() ||
          ticket.assignedAdminUser.email ||
          "Staff",
      }
    : null;
  return {
    id: ticket.id,
    ownerId: ticket.ownerId,
    tenantId: ticket.tenantId,
    ticketNumber: ticket.ticketNumber ?? "00-0000",
    subject: ticket.subject,
    body: ticket.body,
    status: ticket.status,
    priority: ticket.priority,
    category: ticket.category,
    adminNote: ticket.adminNote,
    assignedAdminUserId: ticket.assignedAdminUserId,
    assignee,
    salesLeadStage:
      requesterType === "PUBLIC" ? ticket.salesLeadStage ?? "NEW" : ticket.salesLeadStage,
    salesLeadUpdatedAt: ticket.salesLeadUpdatedAt?.toISOString() ?? null,
    createdAt: ticket.createdAt.toISOString(),
    updatedAt: ticket.updatedAt.toISOString(),
    requesterType: requesterType as "OWNER" | "TENANT" | "PUBLIC",
    requesterName: ticket.owner?.name ?? ticket.tenant?.name ?? ticket.publicName ?? "Unknown",
    requesterEmail: ticket.owner?.email ?? ticket.tenant?.email ?? ticket.publicEmail ?? null,
    requesterMeta: ticket.ownerId
      ? `${ticket.owner?.salonName || "Owner account"}`
      : ticket.tenant
        ? `${ticket.tenant.location?.name || "Location"} | ${ticket.tenant.suite?.name || "Unassigned"}`
        : ticket.publicPhone
          ? `Outside contact | ${ticket.publicPhone}`
          : "Outside contact",
    requesterAccountActive: ticket.owner?.user?.isActive ?? ticket.tenant?.user?.isActive ?? false,
    slaBadges: adminSupportTicketSlaBadges(ticket),
    attachments: ticket.attachments
      .filter((a) => !a.replyId)
      .map((attachment) => ({
        id: attachment.id,
        fileName: attachment.fileName,
        mimeType: attachment.mimeType,
        sizeBytes: attachment.sizeBytes,
        createdAt: attachment.createdAt.toISOString(),
      })),
    replies: ticket.replies.map((reply) => ({
      id: reply.id,
      body: reply.body,
      authorRole: reply.authorRole as "ADMIN" | "OWNER" | "TENANT",
      authorLabel:
        reply.authorRole === "ADMIN"
          ? `${reply.author?.name || "Marketplace"} (Staff)`
          : reply.author?.name ||
            ticket.owner?.name ||
            ticket.owner?.salonName ||
            ticket.tenant?.name ||
            "Customer",
      isInternal: Boolean(reply.isInternal),
      createdAt: reply.createdAt.toISOString(),
      attachments: reply.attachments.map((attachment) => ({
        id: attachment.id,
        fileName: attachment.fileName,
        mimeType: attachment.mimeType,
        sizeBytes: attachment.sizeBytes,
        createdAt: attachment.createdAt.toISOString(),
      })),
    })),
  };
}

type AdminSupportAiConversationLink = {
  id: string;
  status: string;
  guidedTopic: string | null;
  updatedAt: string;
  messageCount: number;
};

export async function loadAdminSupportTicketContext(ticket: AdminSupportTicketRecord): Promise<{
  customerContext: AdminSupportCustomerContext;
  relatedTickets: AdminSupportRelatedTicket[];
  aiConversations: AdminSupportAiConversationLink[];
}> {
  const email =
    (ticket.owner?.email || ticket.tenant?.email || ticket.publicEmail || "").trim().toLowerCase() ||
    null;

  const relatedOr: Prisma.SupportTicketWhereInput[] = [];
  if (ticket.ownerId) relatedOr.push({ ownerId: ticket.ownerId });
  if (ticket.tenantId) relatedOr.push({ tenantId: ticket.tenantId });
  if (email) {
    relatedOr.push({ publicEmail: { equals: email, mode: "insensitive" } });
    relatedOr.push({ owner: { is: { email: { equals: email, mode: "insensitive" } } } });
    relatedOr.push({ tenant: { is: { email: { equals: email, mode: "insensitive" } } } });
  }

  const relatedWhere: Prisma.SupportTicketWhereInput = relatedOr.length
    ? { AND: [{ id: { not: ticket.id } }, { OR: relatedOr }] }
    : { id: "__none__" };

  const countWhere: Prisma.SupportTicketWhereInput = relatedOr.length
    ? { OR: relatedOr }
    : { id: ticket.id };

  const [related, totalTicketCount, openTicketCount, ownerByEmail, tenantByEmail, aiConversations] =
    await Promise.all([
      relatedOr.length
        ? prisma.supportTicket.findMany({
            where: relatedWhere,
            select: {
              id: true,
              ticketNumber: true,
              subject: true,
              status: true,
              updatedAt: true,
            },
            orderBy: { updatedAt: "desc" },
            take: 8,
          })
        : Promise.resolve([]),
      prisma.supportTicket.count({ where: countWhere }),
      prisma.supportTicket.count({
        where: {
          ...countWhere,
          status: { not: SupportTicketStatus.RESOLVED },
        },
      }),
      email && !ticket.ownerId
        ? prisma.salonOwner.findFirst({
            where: { email: { equals: email, mode: "insensitive" } },
            select: {
              id: true,
              salonName: true,
              selectedPlan: true,
              stripeSubscriptionStatus: true,
              createdAt: true,
            },
          })
        : Promise.resolve(null),
      email && !ticket.tenantId
        ? prisma.tenant.findFirst({
            where: { email: { equals: email, mode: "insensitive" } },
            select: { id: true, createdAt: true },
          })
        : Promise.resolve(null),
      prisma.aiSupportConversation.findMany({
        where: { supportTicketId: ticket.id },
        orderBy: { updatedAt: "desc" },
        take: 5,
        select: {
          id: true,
          status: true,
          guidedTopic: true,
          updatedAt: true,
          _count: { select: { messages: true } },
        },
      }),
    ]);

  const roles: string[] = [];
  if (ticket.ownerId || ownerByEmail) roles.push("Owner");
  if (ticket.tenantId || tenantByEmail) roles.push("Renter");
  if (!ticket.ownerId && !ticket.tenantId && !ownerByEmail && !tenantByEmail) roles.push("Sales lead");

  const owner = ticket.owner
    ? {
        salonName: ticket.owner.salonName,
        selectedPlan: ticket.owner.selectedPlan,
        stripeSubscriptionStatus: ticket.owner.stripeSubscriptionStatus,
        createdAt: ticket.owner.createdAt,
        id: ticket.owner.id,
      }
    : ownerByEmail;

  const accountType: AdminSupportCustomerContext["accountType"] = ticket.ownerId
    ? "Owner"
    : ticket.tenantId
      ? "Renter"
      : ownerByEmail
        ? "Owner"
        : tenantByEmail
          ? "Renter"
          : "Sales lead";

  let profileHref: string | null = null;
  if (email && (ticket.ownerId || ticket.tenantId || ownerByEmail || tenantByEmail)) {
    profileHref = `/admin/clients?q=${encodeURIComponent(email)}`;
  } else if (ticket.ownerId) {
    profileHref = `/admin/clients/owner/${ticket.ownerId}`;
  }

  return {
    customerContext: {
      accountType,
      roles: roles.length ? roles : [accountType],
      planLabel: owner ? planLabel(owner.selectedPlan) : null,
      subscriptionStatus: owner ? subscriptionLabel(owner.stripeSubscriptionStatus) : null,
      accountCreatedAt: (
        ticket.owner?.createdAt ||
        ticket.tenant?.createdAt ||
        owner?.createdAt ||
        tenantByEmail?.createdAt ||
        null
      )?.toISOString() ?? null,
      salonName: owner?.salonName || ticket.owner?.salonName || null,
      openTicketCount,
      totalTicketCount,
      profileHref,
    },
    relatedTickets: related.map((row) => ({
      id: row.id,
      ticketNumber: row.ticketNumber ?? "00-0000",
      subject: row.subject,
      status: row.status,
      updatedAt: row.updatedAt.toISOString(),
    })),
    aiConversations: aiConversations.map((row) => ({
      id: row.id,
      status: row.status,
      guidedTopic: row.guidedTopic,
      updatedAt: row.updatedAt.toISOString(),
      messageCount: row._count.messages,
    })),
  };
}

/** Unresolved tickets whose latest reply is not from staff (or have no replies yet). */
export async function listNeedsReplySupportTicketIds() {
  return prisma.$queryRaw<{ id: string }[]>`
    SELECT st.id
    FROM "SupportTicket" st
    LEFT JOIN LATERAL (
      SELECT r."authorRole"
      FROM "SupportTicketReply" r
      WHERE r."ticketId" = st.id
        AND r."isInternal" = false
      ORDER BY r."createdAt" DESC
      LIMIT 1
    ) last_reply ON true
    WHERE st.status <> 'RESOLVED'
      AND (last_reply."authorRole" IS NULL OR last_reply."authorRole" <> 'ADMIN')
  `.then((rows) => rows.map((row) => row.id));
}

/** Unresolved tickets where staff already replied and we're waiting on the customer. */
export async function listWaitingOnCustomerSupportTicketIds() {
  return prisma.$queryRaw<{ id: string }[]>`
    SELECT st.id
    FROM "SupportTicket" st
    INNER JOIN LATERAL (
      SELECT r."authorRole"
      FROM "SupportTicketReply" r
      WHERE r."ticketId" = st.id
        AND r."isInternal" = false
      ORDER BY r."createdAt" DESC
      LIMIT 1
    ) last_reply ON true
    WHERE st.status <> 'RESOLVED'
      AND last_reply."authorRole" = 'ADMIN'
  `.then((rows) => rows.map((row) => row.id));
}
