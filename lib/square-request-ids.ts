import { createHash } from "node:crypto";

const SQUARE_IDEMPOTENCY_KEY_MAX_LENGTH = 45;
const SQUARE_REFERENCE_ID_MAX_LENGTH = 40;

function hashParts(parts: Array<string | number>): string {
  return createHash("sha256")
    .update(parts.map(String).join("\u0000"))
    .digest("hex");
}

export function createSquareIdempotencyKey(
  namespace: string,
  ...parts: Array<string | number>
): string {
  const scope = namespace.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "request";
  const key = `nxr-${scope}-${hashParts([namespace, ...parts]).slice(0, 32)}`;
  return key.slice(0, SQUARE_IDEMPOTENCY_KEY_MAX_LENGTH);
}

export function createSquareReferenceId(value: string): string {
  const normalized = value.trim();
  if (normalized.length <= SQUARE_REFERENCE_ID_MAX_LENGTH) return normalized;
  return `nxr-${hashParts([normalized]).slice(0, 32)}`;
}
