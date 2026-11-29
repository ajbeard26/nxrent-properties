/** Validate file content matches declared MIME type using magic bytes. */

function bufferMatchesMime(buf: Buffer, mime: string): boolean {
  if (buf.length === 0) return false;
  const m = mime.toLowerCase();

  if (m === "image/png") {
    return buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (m === "image/jpeg" || m === "image/jpg") {
    return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (m === "image/webp") {
    return (
      buf.length >= 12 &&
      buf[0] === 0x52 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x46 &&
      buf[8] === 0x57 &&
      buf[9] === 0x45 &&
      buf[10] === 0x42 &&
      buf[11] === 0x50
    );
  }
  if (m === "image/gif") {
    return (
      buf.length >= 6 &&
      buf[0] === 0x47 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x38 &&
      (buf[4] === 0x39 || buf[4] === 0x37) &&
      buf[5] === 0x61
    );
  }
  if (m === "application/pdf") {
    return buf.length >= 5 && buf.subarray(0, 5).toString("ascii") === "%PDF-";
  }
  if (m === "text/plain") {
    // Reject binary/control chars except common whitespace.
    const sample = buf.subarray(0, Math.min(buf.length, 512));
    for (const b of sample) {
      if (b === 0x09 || b === 0x0a || b === 0x0d) continue;
      if (b < 0x20 || b === 0x7f) return false;
    }
    return true;
  }
  if (m === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    return (
      buf.length >= 4 &&
      buf[0] === 0x50 &&
      buf[1] === 0x4b &&
      buf[2] === 0x03 &&
      buf[3] === 0x04
    );
  }
  if (m === "application/vnd.ms-excel" || m === "application/msword") {
    return (
      buf.length >= 8 &&
      buf[0] === 0xd0 &&
      buf[1] === 0xcf &&
      buf[2] === 0x11 &&
      buf[3] === 0xe0 &&
      buf[4] === 0xa1 &&
      buf[5] === 0xb1 &&
      buf[6] === 0x1a &&
      buf[7] === 0xe1
    );
  }
  if (m === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") {
    return (
      buf.length >= 4 &&
      buf[0] === 0x50 &&
      buf[1] === 0x4b &&
      buf[2] === 0x03 &&
      buf[3] === 0x04
    );
  }

  return false;
}

export function rejectIfMimeMismatch(buf: Buffer, mime: string): string | null {
  if (!bufferMatchesMime(buf, mime)) {
    return "File content does not match declared type";
  }
  return null;
}
