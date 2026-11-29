import "server-only";
import { prisma } from "@/lib/prisma";
import type { AmbassadorProgramConfig } from "@/lib/ambassador/config";
import { getAmbassadorProgramConfig } from "@/lib/ambassador/config";
import { ambassadorW9AllowsPayout } from "@/lib/ambassador/access";

export { ambassadorW9AllowsPayout } from "@/lib/ambassador/access";

export async function ambassadorTaxAllowsPayout(
  profileId: string,
  config?: AmbassadorProgramConfig,
): Promise<boolean> {
  const cfg = config ?? (await getAmbassadorProgramConfig());
  const tax = await prisma.ambassadorTaxProfile.findUnique({
    where: { profileId },
    select: { w9Status: true },
  });
  return ambassadorW9AllowsPayout(tax?.w9Status, cfg.requireTaxDocsBeforePayout);
}

/** Safe tax summary for admin/partner UIs — never includes raw TIN. */
export async function getAmbassadorTaxSummary(profileId: string) {
  const [tax, docs] = await Promise.all([
    prisma.ambassadorTaxProfile.findUnique({ where: { profileId } }),
    prisma.ambassadorTaxDocument.findMany({
      where: { profileId },
      orderBy: { uploadedAt: "desc" },
      take: 20,
      select: {
        id: true,
        kind: true,
        fileName: true,
        status: true,
        taxYear: true,
        uploadedAt: true,
        mimeType: true,
      },
    }),
  ]);
  return {
    registrationType: tax?.registrationType ?? null,
    legalName: tax?.legalName ?? null,
    businessName: tax?.businessName ?? null,
    taxIdLast4: tax?.taxIdLast4 ?? null,
    w9Status: tax?.w9Status ?? "MISSING",
    reviewedAt: tax?.reviewedAt?.toISOString() ?? null,
    documents: docs.map((d) => ({
      ...d,
      uploadedAt: d.uploadedAt.toISOString(),
    })),
  };
}
