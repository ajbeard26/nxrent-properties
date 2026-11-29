import { prisma } from "@/lib/prisma";
import { sanitizeAgreementHtml, agreementContentHash } from "@/lib/agreements/sanitize-html";
import { extractMergeTags } from "@/lib/agreements/merge-tags";
import { recordAgreementAudit } from "@/lib/agreements/audit";
import {
  ensureAgreementFieldIds,
  signFieldCreatesFromHtml,
} from "@/lib/agreements/sign-fields";
import { revokeDocumentSignTokens } from "@/lib/agreements/tokens";

export async function archiveAgreementDocument(opts: {
  documentId: string;
  ownerId: string;
  actorLabel?: string | null;
  actorUserId?: string | null;
}) {
  const doc = await prisma.agreementDocument.findFirst({
    where: { id: opts.documentId, ownerId: opts.ownerId },
    select: { id: true, status: true, archivedAt: true },
  });
  if (!doc) return { ok: false as const, error: "Agreement not found.", status: 404 };
  if (doc.archivedAt || doc.status === "ARCHIVED") {
    return { ok: false as const, error: "Already archived.", status: 409 };
  }
  if (["AWAITING", "PARTIAL"].includes(doc.status)) {
    await revokeDocumentSignTokens(doc.id);
  }
  const now = new Date();
  await prisma.agreementDocument.update({
    where: { id: doc.id },
    data: { status: "ARCHIVED", archivedAt: now, lastActivityAt: now },
  });
  await recordAgreementAudit({
    documentId: doc.id,
    eventType: "ARCHIVED",
    actorLabel: opts.actorLabel || "Owner",
    actorUserId: opts.actorUserId,
  });
  return { ok: true as const, status: "ARCHIVED" };
}

export async function duplicateAgreementDocument(opts: {
  documentId: string;
  ownerId: string;
  actorLabel?: string | null;
  actorUserId?: string | null;
}) {
  const source = await prisma.agreementDocument.findFirst({
    where: { id: opts.documentId, ownerId: opts.ownerId },
    select: {
      title: true,
      agreementType: true,
      tenantId: true,
      suiteId: true,
      locationId: true,
      templateId: true,
      versions: {
        orderBy: { version: "desc" },
        take: 1,
        select: { bodyHtml: true },
      },
    },
  });
  if (!source?.versions[0]) {
    return { ok: false as const, error: "Agreement not found.", status: 404 };
  }

  const bodyHtml = ensureAgreementFieldIds(sanitizeAgreementHtml(source.versions[0].bodyHtml));
  const title = source.title.startsWith("Copy of ")
    ? source.title.slice(0, 240)
    : `Copy of ${source.title}`.slice(0, 240);
  const fieldCreates = signFieldCreatesFromHtml(bodyHtml, true);

  const created = await prisma.agreementDocument.create({
    data: {
      ownerId: opts.ownerId,
      tenantId: source.tenantId,
      suiteId: source.suiteId,
      locationId: source.locationId,
      templateId: source.templateId,
      title,
      agreementType: source.agreementType,
      status: "DRAFT",
      lastActivityAt: new Date(),
      versions: {
        create: {
          version: 1,
          bodyHtml,
          contentHash: agreementContentHash(bodyHtml),
          signFields: {
            create: fieldCreates.map((c) => ({
              recipientRole: c.recipientRole,
              fieldType: c.fieldType,
              label: c.label,
              required: c.required,
              ...("layout" in c && c.layout ? { layout: c.layout } : {}),
            })),
          },
        },
      },
      auditEvents: {
        create: {
          eventType: "CREATED",
          actorLabel: opts.actorLabel || "Owner",
          actorUserId: opts.actorUserId,
          metadata: {
            duplicatedFrom: opts.documentId,
            mergeTags: extractMergeTags(bodyHtml),
          },
        },
      },
    },
    select: { id: true },
  });

  return { ok: true as const, documentId: created.id };
}
