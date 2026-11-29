import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAgreementsOwner, canEditCustomTemplates } from "@/lib/agreements/access";
import { ensurePlatformAgreementTemplates } from "@/lib/agreements/ensure-platform-templates";
import { sanitizeAgreementHtml, agreementContentHash } from "@/lib/agreements/sanitize-html";
import { extractMergeTags } from "@/lib/agreements/merge-tags";
import { agreementTypeLabel } from "@/lib/agreements/status";
import { AGREEMENT_LEGAL_DISCLAIMER } from "@/lib/agreements/platform-templates";

function templateDto(row: {
  id: string;
  ownerId: string | null;
  platformKey: string | null;
  name: string;
  agreementType: string;
  description: string | null;
  updatedAt: Date;
  versions: Array<{ id: string; version: number; bodyHtml: string; createdAt: Date }>;
}) {
  const latest = row.versions[0] ?? null;
  return {
    id: row.id,
    ownerId: row.ownerId,
    platformKey: row.platformKey,
    isPlatform: row.ownerId == null,
    name: row.name,
    agreementType: row.agreementType,
    agreementTypeLabel: agreementTypeLabel(row.agreementType),
    description: row.description,
    updatedAt: row.updatedAt.toISOString(),
    latestVersion: latest
      ? {
          id: latest.id,
          version: latest.version,
          bodyHtml: latest.bodyHtml,
          createdAt: latest.createdAt.toISOString(),
          mergeTags: extractMergeTags(latest.bodyHtml),
        }
      : null,
  };
}

/** GET /api/agreements/templates — platform starters + owner customs. */
export async function GET(req: Request) {
  const access = await requireAgreementsOwner(req, "tenants.read");
  if ("error" in access) return access.error;

  await ensurePlatformAgreementTemplates();

  const templates = await prisma.agreementTemplate.findMany({
    where: {
      archivedAt: null,
      OR: [{ ownerId: null }, { ownerId: access.owner.id }],
    },
    orderBy: [{ ownerId: "asc" }, { name: "asc" }],
    select: {
      id: true,
      ownerId: true,
      platformKey: true,
      name: true,
      agreementType: true,
      description: true,
      updatedAt: true,
      versions: {
        orderBy: { version: "desc" },
        take: 1,
        select: { id: true, version: true, bodyHtml: true, createdAt: true },
      },
    },
  });

  return NextResponse.json({
    disclaimer: AGREEMENT_LEGAL_DISCLAIMER,
    canEditCustom: canEditCustomTemplates(access.owner.selectedPlan),
    templates: templates.map(templateDto),
  });
}

/** POST /api/agreements/templates — create owner custom template (or duplicate from source). */
export async function POST(req: Request) {
  const access = await requireAgreementsOwner(req, "tenants.write");
  if ("error" in access) return access.error;
  if (!canEditCustomTemplates(access.owner.selectedPlan)) {
    return NextResponse.json({ error: "Custom templates require Growth or Scale." }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const sourceTemplateId = String(body.sourceTemplateId ?? "").trim() || null;
  let name = String(body.name ?? "").trim().slice(0, 200);
  let agreementType = String(body.agreementType ?? "CUSTOM").trim().slice(0, 64) || "CUSTOM";
  let description =
    body.description == null ? null : String(body.description).trim().slice(0, 500) || null;
  let bodyHtml = sanitizeAgreementHtml(String(body.bodyHtml ?? "<p></p>"));

  if (sourceTemplateId) {
    await ensurePlatformAgreementTemplates();
    const source = await prisma.agreementTemplate.findFirst({
      where: {
        id: sourceTemplateId,
        archivedAt: null,
        OR: [{ ownerId: null }, { ownerId: access.owner.id }],
      },
      select: {
        name: true,
        agreementType: true,
        description: true,
        versions: { orderBy: { version: "desc" }, take: 1, select: { bodyHtml: true } },
      },
    });
    if (!source?.versions[0]) {
      return NextResponse.json({ error: "Source template not found." }, { status: 404 });
    }
    if (!name) name = `${source.name} (copy)`.slice(0, 200);
    if (!body.agreementType) agreementType = source.agreementType;
    if (body.description === undefined) description = source.description;
    if (!body.bodyHtml) bodyHtml = sanitizeAgreementHtml(source.versions[0].bodyHtml);
  }

  if (!name) return NextResponse.json({ error: "Name is required." }, { status: 400 });

  const created = await prisma.agreementTemplate.create({
    data: {
      ownerId: access.owner.id,
      platformKey: null,
      name,
      agreementType,
      description,
      versions: {
        create: {
          version: 1,
          bodyHtml,
          mergeTags: extractMergeTags(bodyHtml),
          requiredRoles: ["RENTER", "OWNER"],
          changelog: sourceTemplateId ? "Duplicated template" : "Created",
        },
      },
    },
    select: {
      id: true,
      ownerId: true,
      platformKey: true,
      name: true,
      agreementType: true,
      description: true,
      updatedAt: true,
      versions: {
        orderBy: { version: "desc" },
        take: 1,
        select: { id: true, version: true, bodyHtml: true, createdAt: true },
      },
    },
  });

  return NextResponse.json({
    success: true,
    contentHash: agreementContentHash(bodyHtml),
    template: templateDto(created),
  });
}
