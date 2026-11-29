import fs from "fs/promises";
import path from "path";

function agreementsRootDir() {
  const envUploadDir = process.env.NXRENT_UPLOAD_DIR?.trim();
  if (envUploadDir) {
    return path.resolve(/* turbopackIgnore: true */ envUploadDir, "agreements");
  }
  return path.join("storage", "agreements");
}

function agreementPdfDiskPath(ownerId: string, documentId: string, kind: "final" | "certificate") {
  const file = kind === "final" ? "agreement.pdf" : "certificate.pdf";
  return path.join(agreementsRootDir(), ownerId, documentId, file);
}

/** Relative path stored on AgreementDocument (portable across hosts with same upload root). */
function agreementPdfRelativePath(ownerId: string, documentId: string, kind: "final" | "certificate") {
  const file = kind === "final" ? "agreement.pdf" : "certificate.pdf";
  return path.posix.join("agreements", ownerId, documentId, file);
}

export async function writeAgreementPdf(
  ownerId: string,
  documentId: string,
  kind: "final" | "certificate",
  buffer: Buffer,
): Promise<string> {
  const diskPath = agreementPdfDiskPath(ownerId, documentId, kind);
  await fs.mkdir(path.dirname(diskPath), { recursive: true });
  await fs.writeFile(diskPath, buffer);
  return agreementPdfRelativePath(ownerId, documentId, kind);
}

export async function readAgreementPdfByRelativePath(relativePath: string): Promise<Buffer | null> {
  const rel = String(relativePath || "").replace(/\\/g, "/").replace(/^\/+/, "");
  if (!rel.startsWith("agreements/") || rel.includes("..")) return null;

  const envUploadDir = process.env.NXRENT_UPLOAD_DIR?.trim();
  const abs = envUploadDir
    ? path.resolve(/* turbopackIgnore: true */ envUploadDir, rel)
    : path.join("storage", rel);

  try {
    return await fs.readFile(abs);
  } catch {
    return null;
  }
}
