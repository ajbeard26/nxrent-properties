import fs from "fs/promises";
import path from "path";

export const TENANT_DOC_MAX_BYTES = 12 * 1024 * 1024;

/** Allowed upload MIME types → file extension on disk (single segment). */
const TENANT_DOC_MIME_TO_EXT: Record<string, string> = {
  "application/pdf": ".pdf",
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "application/msword": ".doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
};

function tenantDocumentsRootDir() {
  const envUploadDir = process.env.NXRENT_UPLOAD_DIR?.trim();
  if (envUploadDir) {
    return path.resolve(/* turbopackIgnore: true */ envUploadDir);
  }
  return path.join("storage", "tenant-documents");
}

export function tenantDocumentDiskPath(ownerId: string, tenantId: string, docId: string, ext: string) {
  return path.join(tenantDocumentsRootDir(), ownerId, tenantId, `${docId}${ext}`);
}

export async function ensureDirForFile(filePath: string) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
}

export function extForTenantDocMime(mime: string): string | null {
  return TENANT_DOC_MIME_TO_EXT[mime] ?? null;
}

export function safeUploadBaseName(name: string): string {
  const base = path.basename(name).replace(/[\x00-\x1f\\]/g, "_").trim() || "upload";
  return base.slice(0, 200);
}
