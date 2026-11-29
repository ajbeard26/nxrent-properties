import {
  decryptPaymentSecret,
  encryptPaymentSecret,
  paymentSecretsKeyConfigured,
} from "@/lib/payment-secret-crypto-core";

export function assertAmbassadorSecretsKey() {
  if (!paymentSecretsKeyConfigured() && process.env.NODE_ENV === "production") {
    throw new Error("NXRENT_PAYMENT_SECRETS_KEY is required to store ambassador banking and tax data.");
  }
}

export function encryptAmbassadorSecret(plain: string): string {
  const enc = encryptPaymentSecret(plain.trim());
  if (!enc) {
    throw new Error("Unable to encrypt ambassador secret — configure NXRENT_PAYMENT_SECRETS_KEY.");
  }
  if (process.env.NODE_ENV === "production" && !enc.startsWith("nxenc:")) {
    throw new Error("NXRENT_PAYMENT_SECRETS_KEY is required to store ambassador banking and tax data.");
  }
  return enc;
}

export function decryptAmbassadorSecret(stored: string | null | undefined): string | null {
  if (!stored?.trim()) return null;
  return decryptPaymentSecret(stored);
}

export function last4Digits(value: string): string {
  const digits = value.replace(/\D/g, "");
  return digits.slice(-4).padStart(Math.min(4, digits.length), "0") || "****";
}

export function maskAccountNumber(last4: string): string {
  return `••••${last4.slice(-4)}`;
}

export function maskRoutingNumber(last4: string): string {
  return `••••${last4.slice(-4)}`;
}
