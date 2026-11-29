import type { Prisma, PrismaClient } from "@/generated/prisma/client";

type OwnerWorkspaceAuditInput = {
  ownerId: string;
  actorUserId: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  meta?: Prisma.InputJsonValue;
};

type Db = PrismaClient;

/**
 * Append-only owner workspace audit row. Safe to call after successful mutations;
 * failures are swallowed so billing flows are not blocked by logging.
 */
export async function recordOwnerWorkspaceAudit(db: Db, input: OwnerWorkspaceAuditInput): Promise<void> {
  try {
    await db.ownerWorkspaceAuditLog.create({
      data: {
        ownerId: input.ownerId,
        actorUserId: input.actorUserId,
        action: input.action.slice(0, 120),
        targetType: input.targetType?.slice(0, 80) ?? null,
        targetId: input.targetId?.slice(0, 80) ?? null,
        meta: input.meta ?? undefined,
      },
    });
  } catch (err) {
    console.error("[owner-workspace-audit]", input.action, err);
  }
}
