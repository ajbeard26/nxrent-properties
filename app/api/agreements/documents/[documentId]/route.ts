import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAgreementsOwner } from "@/lib/agreements/access";
import { sanitizeAgreementHtml, agreementContentHash } from "@/lib/agreements/sanitize-html";
import { extractMergeTags } from "@/lib/agreements/merge-tags";
import { resolveAgreementMergeContext } from "@/lib/agreements/resolve-context";
import { applyMergeTags } from "@/lib/agreements/merge-tags";
import {
  ensureAgreementFieldIds,
  syncAgreementSignFieldsForVersion,
} from "@/lib/agreements/sign-fields";
import { agreementStatusLabel, agreementTypeLabel } from "@/lib/agreements/status";

type Ctx = { params: Promise<{ documentId: string }> };

async function loadOwnedDraft(ownerId: string, documentId: string) {
  return prisma.agreementDocument.findFirst({
    where: { id: documentId, ownerId },
    select: {
      id: true,
      title: true,
      agreementType: true,
      status: true,
      tenantId: true,
      suiteId: true,
      locationId: true,
      expiresAt: true,
      sentAt: true,
      completedAt: true,
      canceledAt: true,
      finalizedPdfPath: true,
      certificatePdfPath: true,
      createdAt: true,
      updatedAt: true,
      lastActivityAt: true,
      tenant: { select: { id: true, name: true, email: true } },
      recipients: {
        orderBy: [{ signOrder: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          status: true,
          signOrder: true,
          signedAt: true,
          declinedAt: true,
          signedName: true,
        },
      },
      auditEvents: {
        orderBy: { createdAt: "desc" },
        take: 40,
        select: {
          id: true,
          eventType: true,
          actorLabel: true,
          createdAt: true,
          metadata: true,
        },
      },
      versions: {
        orderBy: { version: "desc" },
        take: 1,
        select: { id: true, version: true, bodyHtml: true, contentHash: true, createdAt: true },
      },
    },
  });
}

function documentActions(status: string) {
  return {
    editDraft: status === "DRAFT",
    sendForSignature: status === "DRAFT",
    cancelPending: status === "AWAITING" || status === "PARTIAL",
    downloadPdf: status === "COMPLETED",
  };
}

function documentDto(
  doc: NonNullable<Awaited<ReturnType<typeof loadOwnedDraft>>>,
) {
  const latest = doc.versions[0] ?? null;
  return {
    id: doc.id,
    title: doc.title,
    agreementType: doc.agreementType,
    agreementTypeLabel: agreementTypeLabel(doc.agreementType),
    status: doc.status,
    statusLabel: agreementStatusLabel(doc.status),
    tenantId: doc.tenantId,
    renterName: doc.tenant?.name ?? null,
    renterEmail: doc.tenant?.email ?? null,
    suiteId: doc.suiteId,
    locationId: doc.locationId,
    expiresAt: doc.expiresAt?.toISOString() ?? null,
    sentAt: doc.sentAt?.toISOString() ?? null,
    completedAt: doc.completedAt?.toISOString() ?? null,
    canceledAt: doc.canceledAt?.toISOString() ?? null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    lastActivityAt: doc.lastActivityAt.toISOString(),
    editable: doc.status === "DRAFT",
    hasFinalPdf: Boolean(doc.finalizedPdfPath),
    hasCertificatePdf: Boolean(doc.certificatePdfPath),
    actions: documentActions(doc.status),
    recipients: doc.recipients.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      role: r.role,
      status: r.status,
      signOrder: r.signOrder,
      signedAt: r.signedAt?.toISOString() ?? null,
      declinedAt: r.declinedAt?.toISOString() ?? null,
      signedName: r.signedName,
    })),
    auditEvents: doc.auditEvents.map((e) => ({
      id: e.id,
      eventType: e.eventType,
      actorLabel: e.actorLabel,
      createdAt: e.createdAt.toISOString(),
      metadata: e.metadata,
    })),
    latestVersion: latest
      ? {
          id: latest.id,
          version: latest.version,
          bodyHtml: latest.bodyHtml,
          contentHash: latest.contentHash,
          createdAt: latest.createdAt.toISOString(),
          mergeTags: extractMergeTags(latest.bodyHtml),
        }
      : null,
  };
}

/** GET /api/agreements/documents/[documentId] */
export async function GET(req: Request, ctx: Ctx) {
  const access = await requireAgreementsOwner(req, "tenants.read");
  if ("error" in access) return access.error;
  const { documentId } = await ctx.params;
  const doc = await loadOwnedDraft(access.owner.id, documentId);
  if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const mergeContext = await resolveAgreementMergeContext({
    ownerId: access.owner.id,
    tenantId: doc.tenantId,
    suiteId: doc.suiteId,
    locationId: doc.locationId,
  });

  return NextResponse.json({
    document: documentDto(doc),
    mergeContext,
    previewHtml: doc.versions[0]
      ? sanitizeAgreementHtml(applyMergeTags(doc.versions[0].bodyHtml, mergeContext))
      : "",
  });
}

/** PATCH /api/agreements/documents/[documentId] — auto-save draft (versions on content change). */
export async function PATCH(req: Request, ctx: Ctx) {
  const access = await requireAgreementsOwner(req, "tenants.write");
  if ("error" in access) return access.error;
  const { documentId } = await ctx.params;

  const doc = await loadOwnedDraft(access.owner.id, documentId);
  if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (doc.status !== "DRAFT") {
    return NextResponse.json(
      { error: "Finalized agreements cannot be edited. Duplicate to create a new version." },
      { status: 409 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const data: {
    title?: string;
    tenantId?: string | null;
    suiteId?: string | null;
    expiresAt?: Date | null;
    lastActivityAt: Date;
  } = { lastActivityAt: new Date() };

  if ("title" in body) {
    const title = String(body.title ?? "").trim().slice(0, 240);
    if (!title) return NextResponse.json({ error: "Title is required." }, { status: 400 });
    data.title = title;
  }
  if ("tenantId" in body) {
    const tenantId = body.tenantId == null || body.tenantId === "" ? null : String(body.tenantId);
    if (tenantId) {
      const tenant = await prisma.tenant.findFirst({
        where: { id: tenantId, location: { ownerId: access.owner.id } },
        select: { id: true },
      });
      if (!tenant) return NextResponse.json({ error: "Renter not found." }, { status: 404 });
    }
    data.tenantId = tenantId;
  }
  if ("suiteId" in body) {
    data.suiteId = body.suiteId == null || body.suiteId === "" ? null : String(body.suiteId);
  }
  if ("expiresAt" in body) {
    if (body.expiresAt == null || body.expiresAt === "") data.expiresAt = null;
    else {
      const d = new Date(String(body.expiresAt));
      if (Number.isNaN(d.getTime())) return NextResponse.json({ error: "Invalid expiresAt." }, { status: 400 });
      data.expiresAt = d;
    }
  }

  await prisma.agreementDocument.update({ where: { id: doc.id }, data });

  if ("bodyHtml" in body) {
    const bodyHtml = ensureAgreementFieldIds(sanitizeAgreementHtml(String(body.bodyHtml ?? "")));
    const latest = doc.versions[0];
    const hash = agreementContentHash(bodyHtml);
    if (!latest || latest.contentHash !== hash) {
      const created = await prisma.agreementDocumentVersion.create({
        data: {
          documentId: doc.id,
          version: (latest?.version ?? 0) + 1,
          bodyHtml,
          contentHash: hash,
        },
        select: { id: true },
      });
      await syncAgreementSignFieldsForVersion({ versionId: created.id, bodyHtml });
      await prisma.agreementAuditEvent.create({
        data: {
          documentId: doc.id,
          eventType: "VERSIONED",
          actorLabel: access.owner.name || access.owner.salonName || "Owner",
          actorUserId: access.user?.id ?? null,
          metadata: { version: (latest?.version ?? 0) + 1 },
        },
      });
    } else if (latest.bodyHtml !== bodyHtml) {
      await prisma.agreementDocumentVersion.update({
        where: { id: latest.id },
        data: { bodyHtml },
      });
      await syncAgreementSignFieldsForVersion({ versionId: latest.id, bodyHtml });
    } else {
      await syncAgreementSignFieldsForVersion({ versionId: latest.id, bodyHtml });
    }
  }

  const saved = await loadOwnedDraft(access.owner.id, doc.id);
  return NextResponse.json({
    success: true,
    document: saved ? documentDto(saved) : null,
  });
}
