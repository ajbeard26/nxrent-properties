import { prisma } from "@/lib/prisma";
import {
  summarizeComplianceDocs,
  type ComplianceSnapshot,
} from "@/lib/compliance-doc-status";

export async function tenantLicenseAndCeState(tenantId: string): Promise<{
  license: ComplianceSnapshot;
  ce: ComplianceSnapshot;
}> {
  const docs = await prisma.tenantDocument.findMany({
    where: { tenantId, docCategory: { in: ["LICENSE", "CE"] } },
    select: { docCategory: true, expiresAt: true },
    orderBy: [{ expiresAt: "desc" }, { createdAt: "desc" }],
  });
  return {
    license: summarizeComplianceDocs(docs.filter((d) => d.docCategory === "LICENSE")),
    ce: summarizeComplianceDocs(docs.filter((d) => d.docCategory === "CE")),
  };
}

export function mapComplianceDocsByTenant<
  T extends { tenantId: string; docCategory: string | null; expiresAt: Date | null },
>(docs: T[]): Record<string, { license: ComplianceSnapshot; ce: ComplianceSnapshot }> {
  const byTenant = new Map<string, T[]>();
  for (const doc of docs) {
    const list = byTenant.get(doc.tenantId) ?? [];
    list.push(doc);
    byTenant.set(doc.tenantId, list);
  }
  const out: Record<string, { license: ComplianceSnapshot; ce: ComplianceSnapshot }> = {};
  for (const [tenantId, list] of byTenant) {
    out[tenantId] = {
      license: summarizeComplianceDocs(list.filter((d) => d.docCategory === "LICENSE")),
      ce: summarizeComplianceDocs(list.filter((d) => d.docCategory === "CE")),
    };
  }
  return out;
}
