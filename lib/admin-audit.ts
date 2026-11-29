import type { Prisma } from "@/generated/prisma/client";
import { clientIpFromRequest } from "@/lib/client-ip";

function auditMetaFromRequest(req: Request): { ip: string | null; userAgent: string | null } {
  const raw = clientIpFromRequest(req);
  const ip = raw === "unknown" ? null : raw;
  const userAgent = req.headers.get("user-agent");
  return {
    ip: ip ? ip.slice(0, 64) : null,
    userAgent: userAgent ? userAgent.slice(0, 512) : null,
  };
}

type AuditDb = {
  adminAuditLog: { create: (args: { data: Prisma.AdminAuditLogCreateInput }) => Promise<unknown> };
};

/**
 * Best-effort audit row; never throws (logs to console on failure).
 */
export async function recordAdminAudit(
  db: AuditDb,
  params: {
    actor: { id: string; email: string };
    action: string;
    targetType?: string | null;
    targetId?: string | null;
    meta?: Record<string, unknown> | null;
    req?: Request | null;
  },
): Promise<void> {
  const { ip, userAgent } = params.req ? auditMetaFromRequest(params.req) : { ip: null, userAgent: null };
  try {
    await db.adminAuditLog.create({
      data: {
        actor: { connect: { id: params.actor.id } },
        actorEmail: params.actor.email.slice(0, 320),
        action: params.action.slice(0, 160),
        targetType: params.targetType ? params.targetType.slice(0, 80) : null,
        targetId: params.targetId ? params.targetId.slice(0, 80) : null,
        meta:
          params.meta === undefined || params.meta === null
            ? undefined
            : (params.meta as Prisma.InputJsonValue),
        ip,
        userAgent,
      },
    });
  } catch (e) {
    console.error("[admin-audit] failed to record", params.action, e);
  }
}
