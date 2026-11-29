import fs from "fs/promises";
import { prisma } from "@/lib/prisma";
import { recognizeDocumentImage } from "@/lib/document-ocr";
import { extForTenantDocMime, tenantDocumentDiskPath } from "@/lib/tenant-documents-storage";

export async function scanTenantDocumentImage(opts: {
  ownerId: string;
  document: { id: string; tenantId: string; mimeType: string; externalUrl: string | null };
}) {
  if (opts.document.externalUrl) throw new Error("OCR is only available for uploaded images.");
  if (!/^image\/(?:jpeg|png|webp)$/i.test(opts.document.mimeType)) {
    throw new Error("OCR currently supports JPG, PNG, and WebP images.");
  }
  const ext = extForTenantDocMime(opts.document.mimeType);
  if (!ext) throw new Error("Unsupported image type.");
  const diskPath = tenantDocumentDiskPath(opts.ownerId, opts.document.tenantId, opts.document.id, ext);
  await prisma.tenantDocument.update({
    where: { id: opts.document.id },
    data: { ocrStatus: "PROCESSING" },
  });
  try {
    const buffer = await fs.readFile(diskPath);
    const result = await recognizeDocumentImage(buffer);
    await prisma.tenantDocument.update({
      where: { id: opts.document.id },
      data: {
        ocrStatus: "READY",
        ocrText: result.text,
        ocrExtracted: result.suggestion,
        ocrScannedAt: new Date(),
      },
    });
    return result;
  } catch (error) {
    await prisma.tenantDocument.update({
      where: { id: opts.document.id },
      data: { ocrStatus: "FAILED", ocrScannedAt: new Date() },
    }).catch(() => {});
    throw error;
  }
}
