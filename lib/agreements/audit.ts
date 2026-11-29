import type { AgreementAuditEventType, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { hashAgreementIp } from "@/lib/agreements/tokens";

export async function recordAgreementAudit(opts: {
  documentId: string;
  eventType: AgreementAuditEventType;
  actorLabel?: string | null;
  actorUserId?: string | null;
  recipientId?: string | null;
  metadata?: Prisma.InputJsonValue;
  ip?: string | null;
  userAgent?: string | null;
}) {
  return prisma.agreementAuditEvent.create({
    data: {
      documentId: opts.documentId,
      eventType: opts.eventType,
      actorLabel: opts.actorLabel?.trim().slice(0, 200) || null,
      actorUserId: opts.actorUserId ?? null,
      recipientId: opts.recipientId ?? null,
      metadata: opts.metadata ?? undefined,
      ipHash: hashAgreementIp(opts.ip),
      userAgent: opts.userAgent?.trim().slice(0, 500) || null,
    },
  });
}

export function requestUserAgent(req: Request): string | null {
  return req.headers.get("user-agent")?.trim().slice(0, 500) || null;
}
