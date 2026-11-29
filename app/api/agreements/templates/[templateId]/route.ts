import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAgreementsOwner, canEditCustomTemplates } from "@/lib/agreements/access";
import { sanitizeAgreementHtml, agreementContentHash } from "@/lib/agreements/sanitize-html";
import { extractMergeTags } from "@/lib/agreements/merge-tags";
import { agreementTypeLabel } from "@/lib/agreements/status";

type Ctx = { params: Promise<{ templateId: string }> };

/** GET /api/agreements/templates/[templateId] */
export async function GET(req: Request, ctx: Ctx) {
  const access = await requireAgreementsOwner(req, "tenants.read");
  if ("error" in access) return access.error;
  const { templateId } = await ctx.params;

  const template = await prisma.agreementTemplate.findFirst({
    where: {
      id: templateId,
      archivedAt: null,
      OR: [{ ownerId: null }, { ownerId: access.owner.id }],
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
        take: 5,
        select: { id: true, version: true, bodyHtml: true, createdAt: true, changelog: true },
      },
    },
  });
  if (!template) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const latest = template.versions[0] ?? null;
  return NextResponse.json({
    template: {
      id: template.id,
      ownerId: template.ownerId,
      platformKey: template.platformKey,
      isPlatform: template.ownerId == null,
      name: template.name,
      agreementType: template.agreementType,
      agreementTypeLabel: agreementTypeLabel(template.agreementType),
      description: template.description,
      updatedAt: template.updatedAt.toISOString(),
      versions: template.versions.map((v) => ({
        id: v.id,
        version: v.version,
        bodyHtml: v.bodyHtml,
        createdAt: v.createdAt.toISOString(),
        changelog: v.changelog,
        mergeTags: extractMergeTags(v.bodyHtml),
      })),
      latestVersion: latest
        ? {
            id: latest.id,
            version: latest.version,
            bodyHtml: latest.bodyHtml,
            createdAt: latest.createdAt.toISOString(),
            mergeTags: extractMergeTags(latest.bodyHtml),
          }
        : null,
    },
    canEdit: Boolean(template.ownerId && canEditCustomTemplates(access.owner.selectedPlan)),
  });
}

/** PATCH /api/agreements/templates/[templateId] — edit owner template (versions on body change). */
export async function PATCH(req: Request, ctx: Ctx) {
  const access = await requireAgreementsOwner(req, "tenants.write");
  if ("error" in access) return access.error;
  if (!canEditCustomTemplates(access.owner.selectedPlan)) {
    return NextResponse.json({ error: "Custom templates require Growth or Scale." }, { status: 403 });
  }

  const { templateId } = await ctx.params;
  const template = await prisma.agreementTemplate.findFirst({
    where: { id: templateId, ownerId: access.owner.id, archivedAt: null },
    select: {
      id: true,
      versions: { orderBy: { version: "desc" }, take: 1, select: { version: true, bodyHtml: true } },
    },
  });
  if (!template) {
    return NextResponse.json(
      { error: "Template not found, or platform starters are read-only. Duplicate to edit." },
      { status: 404 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const updates: { name?: string; agreementType?: string; description?: string | null } = {};
  if ("name" in body) {
    const name = String(body.name ?? "").trim().slice(0, 200);
    if (!name) return NextResponse.json({ error: "Name is required." }, { status: 400 });
    updates.name = name;
  }
  if ("agreementType" in body) {
    updates.agreementType = String(body.agreementType ?? "CUSTOM").trim().slice(0, 64) || "CUSTOM";
  }
  if ("description" in body) {
    updates.description =
      body.description == null ? null : String(body.description).trim().slice(0, 500) || null;
  }

  if (Object.keys(updates).length) {
    await prisma.agreementTemplate.update({ where: { id: template.id }, data: updates });
  }

  if ("bodyHtml" in body) {
    const bodyHtml = sanitizeAgreementHtml(String(body.bodyHtml ?? ""));
    const latest = template.versions[0];
    if (!latest || latest.bodyHtml !== bodyHtml) {
      await prisma.agreementTemplateVersion.create({
        data: {
          templateId: template.id,
          version: (latest?.version ?? 0) + 1,
          bodyHtml,
          mergeTags: extractMergeTags(bodyHtml),
          requiredRoles: ["RENTER", "OWNER"],
          changelog: String(body.changelog ?? "Updated").trim().slice(0, 300) || "Updated",
        },
      });
    }
  }

  const saved = await prisma.agreementTemplate.findUnique({
    where: { id: template.id },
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
    contentHash: saved?.versions[0] ? agreementContentHash(saved.versions[0].bodyHtml) : null,
    template: saved
      ? {
          id: saved.id,
          ownerId: saved.ownerId,
          platformKey: saved.platformKey,
          isPlatform: saved.ownerId == null,
          name: saved.name,
          agreementType: saved.agreementType,
          agreementTypeLabel: agreementTypeLabel(saved.agreementType),
          description: saved.description,
          updatedAt: saved.updatedAt.toISOString(),
          latestVersion: saved.versions[0]
            ? {
                id: saved.versions[0].id,
                version: saved.versions[0].version,
                bodyHtml: saved.versions[0].bodyHtml,
                createdAt: saved.versions[0].createdAt.toISOString(),
                mergeTags: extractMergeTags(saved.versions[0].bodyHtml),
              }
            : null,
        }
      : null,
  });
}

/** DELETE /api/agreements/templates/[templateId] — archive owner custom template. */
export async function DELETE(req: Request, ctx: Ctx) {
  const access = await requireAgreementsOwner(req, "tenants.write");
  if ("error" in access) return access.error;
  const { templateId } = await ctx.params;

  const template = await prisma.agreementTemplate.findFirst({
    where: { id: templateId, ownerId: access.owner.id },
    select: { id: true },
  });
  if (!template) {
    return NextResponse.json({ error: "Only your custom templates can be archived." }, { status: 404 });
  }

  await prisma.agreementTemplate.update({
    where: { id: template.id },
    data: { archivedAt: new Date() },
  });
  return NextResponse.json({ success: true });
}
