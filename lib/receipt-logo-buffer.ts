import { fetchReceiptLogoBuffer } from "@/lib/fetch-receipt-logo";

const MAX_BYTES = 400_000;

function toBuffer(data: Uint8Array | Buffer | null | undefined): Buffer | null {
  if (data == null) return null;
  if (Buffer.isBuffer(data)) return data;
  return Buffer.from(data);
}

function isAllowedRasterMagic(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // WebP (RIFF....WEBP)
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return true;
  }
  return false;
}

/**
 * Prefer uploaded blob (validated magic); otherwise fetch HTTPS URL (same rules as fetchReceiptLogoBuffer).
 */
export async function resolveReceiptLogoBuffer(opts: {
  blob: Uint8Array | Buffer | null | undefined;
  url: string | null | undefined;
}): Promise<Buffer | null> {
  const buf = toBuffer(opts.blob);
  if (buf && buf.length > 0 && buf.length <= MAX_BYTES && isAllowedRasterMagic(buf)) {
    return buf;
  }
  const u = opts.url?.trim() ?? "";
  if (!u) return null;
  return fetchReceiptLogoBuffer(u);
}

export function receiptLogoBlobLooksValid(buf: Uint8Array | Buffer | null | undefined): boolean {
  const b = toBuffer(buf);
  return Boolean(b && b.length > 0 && b.length <= MAX_BYTES && isAllowedRasterMagic(b));
}
