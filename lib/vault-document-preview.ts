/**
 * Shared vault PDF detection for web UI + Expo (native in-app preview).
 * When changing, run `npx tsc` in `mobile-native` and web typecheck.
 */

export function isVaultPdfDocument(doc: {
  mimeType: string;
  fileName: string;
  externalUrl?: string | null;
}): boolean {
  const mt = doc.mimeType.toLowerCase();
  if (mt.includes("pdf") || mt === "application/x-pdf") return true;
  if (doc.fileName.toLowerCase().endsWith(".pdf")) return true;
  const ext = doc.externalUrl?.trim();
  if (!ext) return false;
  try {
    return new URL(ext).pathname.toLowerCase().endsWith(".pdf");
  } catch {
    return false;
  }
}

/** Same auth as default download; `inline=1` only applies to PDFs (browser / iframe preview). */
export function vaultDownloadResponseHeaders(fileName: string, mimeType: string, req: Request): Headers {
  let wantInline = false;
  try {
    wantInline = new URL(req.url).searchParams.get("inline") === "1";
  } catch {
    /* ignore */
  }
  const asciiName = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  const pdfish = isVaultPdfDocument({ mimeType, fileName, externalUrl: null });
  const mode = wantInline && pdfish ? "inline" : "attachment";
  const h = new Headers();
  h.set("Content-Type", mimeType);
  h.set("Content-Disposition", `${mode}; filename="${asciiName}"`);
  h.set("Cache-Control", "private, no-store");
  return h;
}
