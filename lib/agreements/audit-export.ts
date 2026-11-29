import { prisma } from "@/lib/prisma";

type AgreementAuditExportRow = {
  createdAt: string;
  documentId: string;
  documentTitle: string;
  eventType: string;
  actorLabel: string | null;
  recipientId: string | null;
  recipientEmail: string | null;
  recipientName: string | null;
  metadata: string;
};

function csvEscape(value: string) {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function agreementAuditRowsToCsv(rows: AgreementAuditExportRow[]): string {
  const header = [
    "createdAt",
    "documentId",
    "documentTitle",
    "eventType",
    "actorLabel",
    "recipientId",
    "recipientEmail",
    "recipientName",
    "metadata",
  ];
  const lines = [header.join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.createdAt,
        r.documentId,
        r.documentTitle,
        r.eventType,
        r.actorLabel ?? "",
        r.recipientId ?? "",
        r.recipientEmail ?? "",
        r.recipientName ?? "",
        r.metadata,
      ]
        .map((c) => csvEscape(String(c)))
        .join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}

export async function loadAgreementAuditExport(opts: {
  ownerId: string;
  documentId?: string | null;
  days?: number;
  limit?: number;
}): Promise<AgreementAuditExportRow[]> {
  const days = Math.min(365, Math.max(1, Math.floor(opts.days ?? 90)));
  const limit = Math.min(5000, Math.max(1, Math.floor(opts.limit ?? 2000)));
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const events = await prisma.agreementAuditEvent.findMany({
    where: {
      createdAt: { gte: since },
      document: {
        ownerId: opts.ownerId,
        ...(opts.documentId ? { id: opts.documentId } : {}),
      },
    },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      createdAt: true,
      eventType: true,
      actorLabel: true,
      recipientId: true,
      metadata: true,
      document: { select: { id: true, title: true } },
    },
  });

  const recipientIds = [...new Set(events.map((e) => e.recipientId).filter(Boolean))] as string[];
  const recipients =
    recipientIds.length > 0
      ? await prisma.agreementRecipient.findMany({
          where: { id: { in: recipientIds } },
          select: { id: true, email: true, name: true },
        })
      : [];
  const byId = new Map(recipients.map((r) => [r.id, r]));

  return events.map((e) => {
    const rec = e.recipientId ? byId.get(e.recipientId) : null;
    return {
      createdAt: e.createdAt.toISOString(),
      documentId: e.document.id,
      documentTitle: e.document.title,
      eventType: e.eventType,
      actorLabel: e.actorLabel,
      recipientId: e.recipientId,
      recipientEmail: rec?.email ?? null,
      recipientName: rec?.name ?? null,
      metadata: e.metadata == null ? "" : JSON.stringify(e.metadata),
    };
  });
}
