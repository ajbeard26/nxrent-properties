import fs from "fs/promises";
import path from "path";

/** Maintenance photos only (keep disk and previews predictable). */
export const WORK_ORDER_ATTACH_MAX_BYTES = 8 * 1024 * 1024;

const WORK_ORDER_ATTACH_MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

function workOrderAttachmentsRootDir() {
  const envUploadDir = process.env.NXRENT_UPLOAD_DIR?.trim();
  if (envUploadDir) {
    return path.resolve(/* turbopackIgnore: true */ envUploadDir, "work-order-attachments");
  }
  return path.join("storage", "work-order-attachments");
}

export function workOrderAttachmentDiskPath(ownerId: string, workOrderId: string, attachmentId: string, ext: string) {
  return path.join(workOrderAttachmentsRootDir(), ownerId, workOrderId, `${attachmentId}${ext}`);
}

export async function ensureDirForFile(filePath: string) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
}

export function extForWorkOrderAttachMime(mime: string): string | null {
  return WORK_ORDER_ATTACH_MIME_TO_EXT[mime] ?? null;
}
