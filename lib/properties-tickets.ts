export const PROPERTY_TICKET_STATUSES = ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"] as const;
export const PROPERTY_TICKET_PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;
export const PROPERTY_TICKET_CATEGORIES = [
  "MAINTENANCE",
  "LEASE",
  "PAYMENT",
  "NOISE",
  "OTHER",
] as const;

export type PropertyTicketStatusValue = (typeof PROPERTY_TICKET_STATUSES)[number];
export type PropertyTicketPriorityValue = (typeof PROPERTY_TICKET_PRIORITIES)[number];
export type PropertyTicketCategoryValue = (typeof PROPERTY_TICKET_CATEGORIES)[number];

export function isPropertyTicketStatus(value: unknown): value is PropertyTicketStatusValue {
  return typeof value === "string" && (PROPERTY_TICKET_STATUSES as readonly string[]).includes(value);
}

export function isPropertyTicketPriority(value: unknown): value is PropertyTicketPriorityValue {
  return typeof value === "string" && (PROPERTY_TICKET_PRIORITIES as readonly string[]).includes(value);
}

export function isPropertyTicketCategory(value: unknown): value is PropertyTicketCategoryValue {
  return typeof value === "string" && (PROPERTY_TICKET_CATEGORIES as readonly string[]).includes(value);
}

export function propertyTicketStatusLabel(status: string) {
  if (status === "IN_PROGRESS") return "In progress";
  if (status === "RESOLVED") return "Resolved";
  if (status === "CLOSED") return "Closed";
  return "Open";
}

export function propertyTicketCategoryLabel(category: string) {
  if (category === "MAINTENANCE") return "Maintenance";
  if (category === "LEASE") return "Lease";
  if (category === "PAYMENT") return "Payment";
  if (category === "NOISE") return "Noise";
  return "Other";
}

export function propertyTicketPriorityLabel(priority: string) {
  if (priority === "LOW") return "Low";
  if (priority === "HIGH") return "High";
  if (priority === "URGENT") return "Urgent";
  return "Normal";
}

export type PropertyTicketRow = {
  id: string;
  subject: string;
  body: string;
  category: string;
  priority: string;
  status: string;
  propertyId: string;
  unitId: string | null;
  leaseId: string;
  tenantId: string;
  resolvedAt: Date | null;
  closedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  property?: { id: string; name: string } | null;
  unit?: { id: string; name: string } | null;
  tenant?: { id: string; name: string; email: string } | null;
  lease?: { id: string; unit?: { name: string } | null } | null;
  replies?: Array<{
    id: string;
    authorKind: string;
    body: string;
    createdAt: Date;
  }>;
  attachments?: Array<{
    id: string;
    mimeType: string;
    fileName: string;
    sizeBytes: number;
    uploadedBy: string;
    createdAt: Date;
  }>;
  _count?: { replies: number; attachments?: number };
};

export const PROPERTY_TICKET_ATTACHMENT_SELECT = {
  id: true,
  mimeType: true,
  fileName: true,
  sizeBytes: true,
  uploadedBy: true,
  createdAt: true,
} as const;

export function serializePropertyTicket(
  ticket: PropertyTicketRow,
  opts?: { attachmentUrlBase?: string },
) {
  const attachmentUrlBase =
    opts?.attachmentUrlBase || `/api/properties/tickets/${ticket.id}/attachments`;
  const attachments = (ticket.attachments || []).map((a) => ({
    id: a.id,
    mimeType: a.mimeType,
    fileName: a.fileName,
    sizeBytes: a.sizeBytes,
    uploadedBy: a.uploadedBy,
    createdAt: a.createdAt.toISOString(),
    url: `${attachmentUrlBase}/${a.id}`,
  }));
  return {
    id: ticket.id,
    subject: ticket.subject,
    body: ticket.body,
    category: ticket.category,
    categoryLabel: propertyTicketCategoryLabel(ticket.category),
    priority: ticket.priority,
    priorityLabel: propertyTicketPriorityLabel(ticket.priority),
    status: ticket.status,
    statusLabel: propertyTicketStatusLabel(ticket.status),
    propertyId: ticket.propertyId,
    propertyName: ticket.property?.name ?? null,
    unitId: ticket.unitId,
    unitName: ticket.unit?.name ?? ticket.lease?.unit?.name ?? null,
    leaseId: ticket.leaseId,
    tenantId: ticket.tenantId,
    tenantName: ticket.tenant?.name ?? null,
    tenantEmail: ticket.tenant?.email ?? null,
    replyCount: ticket._count?.replies ?? ticket.replies?.length ?? 0,
    photoCount: ticket._count?.attachments ?? attachments.length,
    attachments,
    replies: (ticket.replies || []).map((r) => ({
      id: r.id,
      authorKind: r.authorKind,
      body: r.body,
      createdAt: r.createdAt.toISOString(),
    })),
    resolvedAt: ticket.resolvedAt?.toISOString() ?? null,
    closedAt: ticket.closedAt?.toISOString() ?? null,
    createdAt: ticket.createdAt.toISOString(),
    updatedAt: ticket.updatedAt.toISOString(),
  };
}
