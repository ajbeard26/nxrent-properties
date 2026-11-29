import { prisma } from "@/lib/prisma";
import {
  PLATFORM_TEMPLATE_DEFS,
  PLATFORM_TEMPLATE_MERGE_TAGS,
} from "@/lib/agreements/platform-templates";
import { sanitizeAgreementHtml } from "@/lib/agreements/sanitize-html";

/** Upsert NXRENT starter templates (ownerId null). Idempotent. */
export async function ensurePlatformAgreementTemplates() {
  for (const def of PLATFORM_TEMPLATE_DEFS) {
    const bodyHtml = sanitizeAgreementHtml(def.bodyHtml);
    const existing = await prisma.agreementTemplate.findUnique({
      where: { platformKey: def.platformKey },
      select: {
        id: true,
        versions: { orderBy: { version: "desc" }, take: 1, select: { id: true, version: true, bodyHtml: true } },
      },
    });

    if (!existing) {
      await prisma.agreementTemplate.create({
        data: {
          ownerId: null,
          platformKey: def.platformKey,
          name: def.name,
          agreementType: def.agreementType,
          description: def.description,
          versions: {
            create: {
              version: 1,
              bodyHtml,
              mergeTags: PLATFORM_TEMPLATE_MERGE_TAGS,
              requiredRoles: ["RENTER", "OWNER"],
              changelog: "Platform starter",
            },
          },
        },
      });
      continue;
    }

    await prisma.agreementTemplate.update({
      where: { id: existing.id },
      data: {
        name: def.name,
        agreementType: def.agreementType,
        description: def.description,
        archivedAt: null,
      },
    });

    const latest = existing.versions[0];
    if (!latest || latest.bodyHtml !== bodyHtml) {
      await prisma.agreementTemplateVersion.create({
        data: {
          templateId: existing.id,
          version: (latest?.version ?? 0) + 1,
          bodyHtml,
          mergeTags: PLATFORM_TEMPLATE_MERGE_TAGS,
          requiredRoles: ["RENTER", "OWNER"],
          changelog: latest ? "Platform starter refresh" : "Platform starter",
        },
      });
    }
  }
}
