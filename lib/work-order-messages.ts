import type { UserRole } from "@/generated/prisma/client";

export function mapWorkOrderMessagesForApi(
  messages: Array<{
    id: string;
    body: string;
    authorRole: UserRole;
    createdAt: Date;
    isSystem?: boolean | null;
    author: { name: string | null } | null;
  }>,
  tenantName: string,
) {
  return messages.map((m) => ({
    id: m.id,
    body: m.body,
    authorRole: m.authorRole,
    isSystem: Boolean(m.isSystem),
    authorLabel: m.isSystem
      ? "System"
      : m.authorRole === "TENANT"
        ? m.author?.name?.trim() || tenantName || "Renter"
        : m.author?.name?.trim() || "Workspace",
    createdAt: m.createdAt,
  }));
}
