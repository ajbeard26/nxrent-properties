import fs from "fs/promises";
import path from "path";

/** Property ticket photos only (JPEG / PNG / WebP). */
export const PROPERTY_TICKET_ATTACH_MAX_BYTES = 8 * 1024 * 1024;
export const PROPERTY_TICKET_ATTACH_MAX_PER_TICKET = 8;

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

function propertyTicketAttachmentsRootDir() {
  const envUploadDir = process.env.NXRENT_UPLOAD_DIR?.trim();
  if (envUploadDir) {
    return path.resolve(/* turbopackIgnore: true */ envUploadDir, "property-ticket-attachments");
  }
  return path.join("storage", "property-ticket-attachments");
}

export function propertyTicketAttachmentDiskPath(
  ownerId: string,
  ticketId: string,
  attachmentId: string,
  ext: string,
) {
  return path.join(propertyTicketAttachmentsRootDir(), ownerId, ticketId, `${attachmentId}${ext}`);
}

export async function ensureDirForFile(filePath: string) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
}

export function extForPropertyTicketAttachMime(mime: string): string | null {
  return MIME_TO_EXT[mime] ?? null;
}
