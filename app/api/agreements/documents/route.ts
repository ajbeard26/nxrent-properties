import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAgreementsOwner } from "@/lib/agreements/access";
import { ensurePlatformAgreementTemplates } from "@/lib/agreements/ensure-platform-templates";
import { sanitizeAgreementHtml, agreementContentHash } from "@/lib/agreements/sanitize-html";
import { extractMergeTags } from "@/lib/agreements/merge-tags";
import { resolveAgreementMergeContext } from "@/lib/agreements/resolve-context";
import { applyMergeTags } from "@/lib/agreements/merge-tags";
import { agreementStatusLabel, agreementTypeLabel } from "@/lib/agreements/status";
import {
  ensureAgreementFieldIds,
  signFieldCreatesFromHtml,
} from "@/lib/agreements/sign-fields";

/** POST /api/agreements/documents — create draft from template (optional tenant). */
export async function POST(req: Request) {
  const access = await requireAgreementsOwner(req, "tenants.write");
  if ("error" in access) return access.error;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const templateId = String(body.templateId ?? "").trim();
  const tenantId = String(body.tenantId ?? "").trim() || null;
  const propertyLeaseId = String(body.propertyLeaseId ?? "").trim() || null;
  const suiteId = String(body.suiteId ?? "").trim() || null;
  const titleOverride = String(body.title ?? "").trim().slice(0, 240) || null;
  const previewMerge = body.previewMerge === true;

  if (!templateId) return NextResponse.json({ error: "templateId is required." }, { status: 400 });
  if (tenantId && propertyLeaseId) {
    return NextResponse.json(
      { error: "Provide either tenantId or propertyLeaseId, not both." },
      { status: 400 },
    );
  }

  await ensurePlatformAgreementTemplates();

  const template = await prisma.agreementTemplate.findFirst({
    where: {
      id: templateId,
      archivedAt: null,
      OR: [{ ownerId: null }, { ownerId: access.owner.id }],
    },
    select: {
      id: true,
      name: true,
      agreementType: true,
      versions: { orderBy: { version: "desc" }, take: 1, select: { bodyHtml: true } },
    },
  });
  if (!template?.versions[0]) {
    return NextResponse.json({ error: "Template not found." }, { status: 404 });
  }

  if (tenantId) {
    const tenant = await prisma.tenant.findFirst({
      where: { id: tenantId, location: { ownerId: access.owner.id } },
      select: { id: true, suiteId: true, locationId: true },
    });
    if (!tenant) return NextResponse.json({ error: "Renter not found." }, { status: 404 });
  }

  if (propertyLeaseId) {
    const lease = await prisma.propertyLease.findFirst({
      where: { id: propertyLeaseId, ownerId: access.owner.id, archivedAt: null },
      select: { id: true },
    });
    if (!lease) return NextResponse.json({ error: "Property lease not found." }, { status: 404 });
  }

  const mergeCtx = await resolveAgreementMergeContext({
    ownerId: access.owner.id,
    tenantId,
    suiteId: suiteId || undefined,
    propertyLeaseId,
  });

  let bodyHtml = ensureAgreementFieldIds(sanitizeAgreementHtml(template.versions[0].bodyHtml));
  if (previewMerge) {
    bodyHtml = ensureAgreementFieldIds(sanitizeAgreementHtml(applyMergeTags(bodyHtml, mergeCtx)));
  }
  if ("bodyHtml" in body) {
    bodyHtml = ensureAgreementFieldIds(sanitizeAgreementHtml(String(body.bodyHtml ?? bodyHtml)));
  }

  const title = titleOverride || `${template.name}${mergeCtx.renter_name ? ` — ${mergeCtx.renter_name}` : ""}`;
  const fieldCreates = signFieldCreatesFromHtml(bodyHtml, true);

  const created = await prisma.agreementDocument.create({
    data: {
      ownerId: access.owner.id,
      tenantId,
      propertyLeaseId,
      suiteId: suiteId || null,
      templateId: template.id,
      title,
      agreementType: template.agreementType,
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
          actorLabel: access.owner.name || access.owner.salonName || "Owner",
          actorUserId: access.user?.id ?? null,
          metadata: {
            templateId: template.id,
            propertyLeaseId,
            mergeTags: extractMergeTags(bodyHtml),
          },
        },
      },
    },
    select: {
      id: true,
      title: true,
      agreementType: true,
      status: true,
      tenantId: true,
      propertyLeaseId: true,
      createdAt: true,
      updatedAt: true,
      versions: {
        orderBy: { version: "desc" },
        take: 1,
        select: { id: true, version: true, bodyHtml: true, contentHash: true },
      },
    },
  });

  return NextResponse.json({
    success: true,
    mergeContext: mergeCtx,
    document: {
      id: created.id,
      title: created.title,
      agreementType: created.agreementType,
      agreementTypeLabel: agreementTypeLabel(created.agreementType),
      status: created.status,
      statusLabel: agreementStatusLabel(created.status),
      tenantId: created.tenantId,
      propertyLeaseId: created.propertyLeaseId,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
      latestVersion: created.versions[0]
        ? {
            id: created.versions[0].id,
            version: created.versions[0].version,
            bodyHtml: created.versions[0].bodyHtml,
            contentHash: created.versions[0].contentHash,
            mergeTags: extractMergeTags(created.versions[0].bodyHtml),
          }
        : null,
    },
  });
}
