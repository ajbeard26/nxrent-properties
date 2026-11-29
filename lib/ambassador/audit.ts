import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

export async function recordAmbassadorAudit(input: {
  profileId?: string | null;
  actorEmail?: string | null;
  action: string;
  meta?: Record<string, unknown> | null;
}) {
  await prisma.ambassadorAuditLog.create({
    data: {
      profileId: input.profileId || null,
      actorEmail: input.actorEmail?.slice(0, 320) || null,
      action: input.action.slice(0, 80),
      meta: (input.meta ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}
