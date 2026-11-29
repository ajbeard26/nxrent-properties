/**
 * SystemConfig keys that hold NXRENT platform payment secrets (encrypt at rest).
 * Publishable keys, Connect client id, Square app id, and Price IDs stay plaintext.
 */
import {
  decryptPaymentSecret,
  encryptPaymentSecret,
} from "@/lib/payment-secret-crypto-core";

export const PLATFORM_PAYMENT_SECRET_CONFIG_KEYS = [
  "platform.stripe.secret_key",
  "platform.stripe.webhook_secret",
  "platform.square_oauth.secret",
  "platform.square.webhook_signature_key",
] as const;

type PlatformPaymentSecretConfigKey = (typeof PLATFORM_PAYMENT_SECRET_CONFIG_KEYS)[number];

export function isPlatformPaymentSecretConfigKey(key: string): key is PlatformPaymentSecretConfigKey {
  return (PLATFORM_PAYMENT_SECRET_CONFIG_KEYS as readonly string[]).includes(key);
}

/** Dual-read decrypt for a SystemConfig value (or env fallback). */
export function unsealPlatformConfigSecret(stored: string | null | undefined): string {
  return decryptPaymentSecret(stored)?.trim() || "";
}

/** Encrypt for SystemConfig write when KEK is configured. */
export function sealPlatformConfigSecret(plain: string | null | undefined): string {
  const sealed = encryptPaymentSecret(plain);
  return sealed?.trim() || "";
}
