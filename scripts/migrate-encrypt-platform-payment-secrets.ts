/**
 * Encrypt NXRENT platform SystemConfig payment secrets (Wave 3).
 *
 * Usage:
 *   npx tsx scripts/migrate-encrypt-platform-payment-secrets.ts
 *   npx tsx scripts/migrate-encrypt-platform-payment-secrets.ts --apply
 *
 * Same KEK as owner secrets: NXRENT_PAYMENT_SECRETS_KEY (+ optional _PREVIOUS for rotate).
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import {
  decryptPaymentSecret,
  encryptPaymentSecret,
  looksEncryptedPaymentSecret,
  paymentSecretsKeyConfigured,
} from "../lib/payment-secret-crypto-core";
import { PLATFORM_PAYMENT_SECRET_CONFIG_KEYS } from "../lib/platform-payment-secrets";

// Avoid lib/prisma (server-only) — same pattern as other tsx migrate scripts.
const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is not set");
}
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
  log: ["error"],
});

const apply = process.argv.includes("--apply");
const rotating = Boolean(process.env.NXRENT_PAYMENT_SECRETS_KEY_PREVIOUS?.trim());

async function main() {
  if (!paymentSecretsKeyConfigured()) {
    console.error("NXRENT_PAYMENT_SECRETS_KEY is not set or is not a 32-byte key (hex or base64)");
    process.exitCode = 1;
    return;
  }

  let wouldEncrypt = 0;
  let alreadyCurrent = 0;
  let missing = 0;
  let updated = 0;

  for (const key of PLATFORM_PAYMENT_SECRET_CONFIG_KEYS) {
    const row = await prisma.systemConfig.findUnique({ where: { key } });
    const raw = row?.value?.trim() || "";
    if (!raw) {
      missing += 1;
      console.log(`[skip] ${key} (empty)`);
      continue;
    }
    if (looksEncryptedPaymentSecret(raw) && !rotating) {
      alreadyCurrent += 1;
      console.log(`[skip] ${key} (already encrypted)`);
      continue;
    }
    const plain = decryptPaymentSecret(raw);
    if (!plain) {
      console.error(`[abort] ${key} could not decrypt`);
      process.exitCode = 1;
      return;
    }
    const sealed = encryptPaymentSecret(plain);
    if (!sealed || !looksEncryptedPaymentSecret(sealed)) {
      console.error(`[abort] ${key} encrypt failed`);
      process.exitCode = 1;
      return;
    }
    wouldEncrypt += 1;
    if (apply) {
      await prisma.systemConfig.upsert({
        where: { key },
        update: { value: sealed },
        create: { key, value: sealed },
      });
      updated += 1;
      console.log(`[applied] ${key}`);
    } else {
      console.log(`[dry-run] ${key} would encrypt`);
    }
  }

  console.log(
    JSON.stringify(
      { mode: apply ? "apply" : "dry-run", rotating, wouldEncrypt, alreadyCurrent, missing, updated },
      null,
      2,
    ),
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });
