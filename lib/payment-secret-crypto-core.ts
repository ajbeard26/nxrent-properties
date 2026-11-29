import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export const PAYMENT_SECRET_PREFIX = "nxenc:v1:";

const KEY_ENV = "NXRENT_PAYMENT_SECRETS_KEY";
const KEY_PREV_ENV = "NXRENT_PAYMENT_SECRETS_KEY_PREVIOUS";

function parseKeyMaterial(raw: string | undefined): Buffer | null {
  const value = raw?.trim() || "";
  if (!value) return null;
  try {
    if (/^[0-9a-fA-F]{64}$/.test(value)) {
      return Buffer.from(value, "hex");
    }
    const buf = Buffer.from(value, "base64");
    if (buf.length === 32) return buf;
  } catch {
    return null;
  }
  return null;
}

function currentKey(): Buffer | null {
  return parseKeyMaterial(process.env[KEY_ENV]);
}

function previousKey(): Buffer | null {
  return parseKeyMaterial(process.env[KEY_PREV_ENV]);
}

export function paymentSecretsKeyConfigured(): boolean {
  return Boolean(currentKey());
}

export function looksEncryptedPaymentSecret(stored: string | null | undefined): boolean {
  return Boolean(stored?.startsWith(PAYMENT_SECRET_PREFIX));
}

/** Any nxenc: envelope — including unknown versions that must not be treated as plaintext. */
function looksLikePaymentSecretEnvelope(stored: string | null | undefined): boolean {
  return Boolean(stored?.startsWith("nxenc:"));
}

function encryptWithKey(plain: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const packed = Buffer.concat([iv, tag, ciphertext]);
  return `${PAYMENT_SECRET_PREFIX}${packed.toString("base64")}`;
}

function decryptWithKey(stored: string, key: Buffer): string | null {
  if (!stored.startsWith(PAYMENT_SECRET_PREFIX)) return null;
  try {
    const packed = Buffer.from(stored.slice(PAYMENT_SECRET_PREFIX.length), "base64");
    if (packed.length < 12 + 16 + 1) return null;
    const iv = packed.subarray(0, 12);
    const tag = packed.subarray(12, 28);
    const ciphertext = packed.subarray(28);
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/**
 * Encrypt for DB storage when `NXRENT_PAYMENT_SECRETS_KEY` is set.
 * Without a key, returns plaintext (dev / pre-migration).
 */
export function encryptPaymentSecret(plain: string | null | undefined): string | null {
  if (plain == null) return null;
  const trimmed = plain.trim();
  if (!trimmed) return null;
  if (looksEncryptedPaymentSecret(trimmed)) return trimmed;
  const key = currentKey();
  if (!key) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "NXRENT_PAYMENT_SECRETS_KEY is required to store payment credentials in production.",
      );
    }
    return trimmed;
  }
  return encryptWithKey(trimmed, key);
}

/**
 * Dual-read decrypt: ciphertext via current then previous key; plaintext returned as-is.
 */
export function decryptPaymentSecret(stored: string | null | undefined): string | null {
  if (stored == null) return null;
  const trimmed = stored.trim();
  if (!trimmed) return null;
  if (looksLikePaymentSecretEnvelope(trimmed) && !looksEncryptedPaymentSecret(trimmed)) {
    console.error("[payment-secret-crypto] Unsupported payment secret envelope version.");
    return null;
  }
  if (!looksEncryptedPaymentSecret(trimmed)) return trimmed;

  const cur = currentKey();
  if (cur) {
    const fromCurrent = decryptWithKey(trimmed, cur);
    if (fromCurrent != null) return fromCurrent;
  }
  const prev = previousKey();
  if (prev) {
    const fromPrev = decryptWithKey(trimmed, prev);
    if (fromPrev != null) return fromPrev;
  }

  console.error(
    "[payment-secret-crypto] Unable to decrypt owner payment secret — check NXRENT_PAYMENT_SECRETS_KEY / _PREVIOUS.",
  );
  return null;
}

/** Encrypt only when a KEK is configured; otherwise leave unchanged (migration helper). */
export function tryEncryptPaymentSecretForMigrate(plain: string): {
  ok: true;
  value: string;
  skipped: boolean;
} | { ok: false; error: string } {
  if (looksEncryptedPaymentSecret(plain)) {
    return { ok: true, value: plain, skipped: true };
  }
  const key = currentKey();
  if (!key) {
    return { ok: false, error: `${KEY_ENV} is not set or is not a 32-byte key (hex or base64)` };
  }
  return { ok: true, value: encryptWithKey(plain.trim(), key), skipped: false };
}
