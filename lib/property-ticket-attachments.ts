import "server-only";

import fs from "fs/promises";
import { prisma } from "@/lib/prisma";
import { rejectIfMimeMismatch } from "@/lib/upload-magic-bytes";
import {
  PROPERTY_TICKET_ATTACH_MAX_BYTES,
  PROPERTY_TICKET_ATTACH_MAX_PER_TICKET,
  ensureDirForFile,
  extForPropertyTicketAttachMime,
  propertyTicketAttachmentDiskPath,
} from "@/lib/property-ticket-attachment-storage";

export type SavedPropertyTicketAttachment = {
  id: string;
  mimeType: string;
  fileName: string;
  sizeBytes: number;
  uploadedBy: string;
  createdAt: Date;
};

export async function savePropertyTicketPhoto(opts: {
  ownerId: string;
  ticketId: string;
  uploadedBy: "TENANT" | "OWNER";
  fileName: string;
  mimeType: string;
  bytes: Buffer;
}): Promise<SavedPropertyTicketAttachment | { error: string; status: number }> {
  const ext = extForPropertyTicketAttachMime(opts.mimeType);
  if (!ext) {
    return { error: "Only JPEG, PNG, or WebP images are allowed.", status: 400 };
  }
  if (opts.bytes.length === 0) {
    return { error: "Empty file", status: 400 };
  }
  if (opts.bytes.length > PROPERTY_TICKET_ATTACH_MAX_BYTES) {
    return { error: "File too large (max 8 MB)", status: 400 };
  }
  const mimeMismatch = rejectIfMimeMismatch(opts.bytes, opts.mimeType);
  if (mimeMismatch) {
    return { error: mimeMismatch, status: 400 };
  }

  const count = await prisma.propertyTicketAttachment.count({
    where: { ticketId: opts.ticketId },
  });
  if (count >= PROPERTY_TICKET_ATTACH_MAX_PER_TICKET) {
    return {
      error: `At most ${PROPERTY_TICKET_ATTACH_MAX_PER_TICKET} photos per ticket.`,
      status: 400,
    };
  }

  const fileName = (opts.fileName || "photo").replace(/[\x00-\x1f\\]/g, "_").slice(0, 200);
  const att = await prisma.propertyTicketAttachment.create({
    data: {
      ticketId: opts.ticketId,
      mimeType: opts.mimeType,
      fileName,
      sizeBytes: opts.bytes.length,
      uploadedBy: opts.uploadedBy,
    },
  });

  const diskPath = propertyTicketAttachmentDiskPath(opts.ownerId, opts.ticketId, att.id, ext);
  try {
    await ensureDirForFile(diskPath);
    await fs.writeFile(diskPath, opts.bytes);
  } catch {
    await prisma.propertyTicketAttachment.delete({ where: { id: att.id } }).catch(() => {});
    return { error: "Could not save file", status: 500 };
  }

  await prisma.propertyTicket.update({
    where: { id: opts.ticketId },
    data: { updatedAt: new Date() },
  });

  return {
    id: att.id,
    mimeType: att.mimeType,
    fileName: att.fileName,
    sizeBytes: att.sizeBytes,
    uploadedBy: att.uploadedBy,
    createdAt: att.createdAt,
  };
}

export async function readPropertyTicketPhotoBytes(opts: {
  ownerId: string;
  ticketId: string;
  attachmentId: string;
  mimeType: string;
}): Promise<Buffer | null> {
  const ext = extForPropertyTicketAttachMime(opts.mimeType);
  if (!ext) return null;
  const diskPath = propertyTicketAttachmentDiskPath(
    opts.ownerId,
    opts.ticketId,
    opts.attachmentId,
    ext,
  );
  try {
    return await fs.readFile(diskPath);
  } catch {
    return null;
  }
}
