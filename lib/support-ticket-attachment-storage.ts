import fs from "fs/promises";
import path from "path";

export const SUPPORT_ATTACHMENT_MAX_BYTES = 8 * 1024 * 1024;
export const SUPPORT_ATTACHMENT_MAX_PER_MESSAGE = 3;
export const SUPPORT_ATTACHMENT_MAX_PER_TICKET = 10;

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
};

function supportAttachmentsRootDir() {
  const uploadDir = process.env.NXRENT_UPLOAD_DIR?.trim();
  return uploadDir
    ? path.resolve(/* turbopackIgnore: true */ uploadDir, "support-ticket-attachments")
    : path.join("storage", "support-ticket-attachments");
}

export function extForSupportAttachmentMime(mime: string) {
  return MIME_TO_EXT[mime] ?? null;
}

export function supportAttachmentDiskPath(ticketId: string, attachmentId: string, ext: string) {
  return path.join(supportAttachmentsRootDir(), ticketId, `${attachmentId}${ext}`);
}

export async function ensureSupportAttachmentDir(filePath: string) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
}

export async function removeSupportAttachmentFile(input: {
  ticketId: string;
  attachmentId: string;
  mimeType: string;
}) {
  const ext = extForSupportAttachmentMime(input.mimeType);
  if (!ext) return;
  await fs.rm(supportAttachmentDiskPath(input.ticketId, input.attachmentId, ext), { force: true });
}
