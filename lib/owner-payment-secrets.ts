import {
  decryptPaymentSecret,
  encryptPaymentSecret,
  looksEncryptedPaymentSecret,
} from "@/lib/payment-secret-crypto-core";

/** SalonOwner columns that hold provider secrets (never publishable keys). */
export const OWNER_PAYMENT_SECRET_FIELDS = [
  "stripeSecretKey",
  "stripeWebhookSecret",
  "squareAccessToken",
  "squareRefreshToken",
  "squareAchAccessToken",
] as const;

type OwnerPaymentSecretField = (typeof OWNER_PAYMENT_SECRET_FIELDS)[number];

type OwnerPaymentSecretBag = Partial<Record<OwnerPaymentSecretField, string | null>>;

/** Decrypt secret fields on an owner row (dual-read). Leaves other fields untouched. */
export function unsealOwnerPaymentSecrets<T extends OwnerPaymentSecretBag>(owner: T): T {
  const next = { ...owner };
  for (const field of OWNER_PAYMENT_SECRET_FIELDS) {
    if (field in next && next[field] != null) {
      next[field] = decryptPaymentSecret(next[field] as string | null) as T[typeof field];
    }
  }
  return next;
}

/** Encrypt secret fields for Prisma writes when KEK is configured. */
export function sealOwnerPaymentSecretsForWrite(
  data: OwnerPaymentSecretBag,
): OwnerPaymentSecretBag {
  const next: OwnerPaymentSecretBag = { ...data };
  for (const field of OWNER_PAYMENT_SECRET_FIELDS) {
    if (field in next) {
      const value = next[field];
      if (value === null) {
        next[field] = null;
      } else if (typeof value === "string") {
        next[field] = encryptPaymentSecret(value);
      }
    }
  }
  return next;
}

export function ownerPaymentSecretIsPresent(stored: string | null | undefined): boolean {
  return Boolean(stored?.trim()) || looksEncryptedPaymentSecret(stored);
}
