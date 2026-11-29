import { prisma } from "@/lib/prisma";
import {
  canUseTenantDocumentVault,
  getDocumentVaultIncludedGb,
  getDocumentVaultNominalLimitBytes,
  getDocumentVaultSoftLimitBytes,
} from "@/lib/plans";

/** Stored file bytes only; external links use mime text/uri-list and do not count. */
async function sumOwnerDocumentVaultStoredBytes(ownerId: string): Promise<number> {
  const agg = await prisma.tenantDocument.aggregate({
    where: {
      mimeType: { not: "text/uri-list" },
      tenant: { location: { ownerId } },
    },
    _sum: { sizeBytes: true },
  });
  return Math.min(Number.MAX_SAFE_INTEGER, Number(agg._sum.sizeBytes ?? 0));
}

export type DocumentVaultQuota = {
  usedBytes: number;
  nominalLimitBytes: number;
  softLimitBytes: number;
  includedGb: number;
  extraStorageGb: number;
  remainingSoftBytes: number;
  overNominalBytes: boolean;
  uploadBlocked: boolean;
};

export async function getOwnerDocumentVaultQuota(ownerId: string): Promise<DocumentVaultQuota | null> {
  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: { selectedPlan: true, documentVaultExtraStorageGb: true },
  });
  if (!owner || !canUseTenantDocumentVault(owner.selectedPlan)) return null;

  const extraStorageGb = Math.max(0, Math.min(500, Math.floor(Number(owner.documentVaultExtraStorageGb) || 0)));
  const includedGb = getDocumentVaultIncludedGb(owner.selectedPlan);
  const nominalLimitBytes = getDocumentVaultNominalLimitBytes(owner.selectedPlan, extraStorageGb);
  const softLimitBytes = getDocumentVaultSoftLimitBytes(owner.selectedPlan, extraStorageGb);

  const usedBytes = await sumOwnerDocumentVaultStoredBytes(ownerId);
  const remainingSoftBytes = Math.max(0, softLimitBytes - usedBytes);
  const overNominalBytes = usedBytes > nominalLimitBytes;
  const uploadBlocked = usedBytes >= softLimitBytes;

  return {
    usedBytes,
    nominalLimitBytes,
    softLimitBytes,
    includedGb,
    extraStorageGb,
    remainingSoftBytes,
    overNominalBytes,
    uploadBlocked,
  };
}

export function vaultCanAcceptUpload(quota: DocumentVaultQuota, additionalBytes: number): boolean {
  if (!Number.isFinite(additionalBytes) || additionalBytes < 0) return false;
  return quota.usedBytes + additionalBytes <= quota.softLimitBytes;
}

export function vaultFileUploadBlockedMessage(): string {
  return "You're out of storage — add more to continue uploading.";
}
