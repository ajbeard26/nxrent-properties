import fs from "fs/promises";
import path from "path";

export const OWNER_DOCUMENT_MAX_BYTES = 20 * 1024 * 1024; // 20 MB
export const OWNER_DOCUMENT_MAX_COUNT = 200;

const OWNER_DOCUMENT_ALLOWED_MIMES: Record<string, string> = {
  "application/pdf": ".pdf",
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "application/msword": ".doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/vnd.ms-excel": ".xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
};

function ownerDocumentsRootDir() {
  const envUploadDir = process.env.NXRENT_UPLOAD_DIR?.trim();
  if (envUploadDir) {
    return path.resolve(/* turbopackIgnore: true */ envUploadDir, "owner-documents");
  }
  return path.join("storage", "owner-documents");
}

export function ownerDocumentDiskPath(ownerId: string, docId: string, ext: string) {
  return path.join(ownerDocumentsRootDir(), ownerId, `${docId}${ext}`);
}

export async function ensureDirForFile(filePath: string) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
}

export function extForOwnerDocumentMime(mime: string): string | null {
  return OWNER_DOCUMENT_ALLOWED_MIMES[mime] ?? null;
}

export function ownerDocumentUrl(docId: string) {
  return `/api/owner-documents/${encodeURIComponent(docId)}/file`;
}
