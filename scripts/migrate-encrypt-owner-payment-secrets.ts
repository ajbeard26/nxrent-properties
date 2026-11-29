/**
 * Encrypt SalonOwner payment secrets at rest (Wave 2).
 *
 * Usage:
 *   npx tsx scripts/migrate-encrypt-owner-payment-secrets.ts           # dry-run
 *   npx tsx scripts/migrate-encrypt-owner-payment-secrets.ts --apply   # write
 *
 * Requires NXRENT_PAYMENT_SECRETS_KEY (32-byte hex or base64).
 * For key rotation: set NXRENT_PAYMENT_SECRETS_KEY_PREVIOUS to the old key,
 * NXRENT_PAYMENT_SECRETS_KEY to the new key, then --apply (re-seals ciphertext).
 * No Stripe/Square API calls.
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
import { OWNER_PAYMENT_SECRET_FIELDS } from "../lib/owner-payment-secrets";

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

  const owners = await prisma.salonOwner.findMany({
    select: {
      id: true,
      email: true,
      stripeSecretKey: true,
      stripeWebhookSecret: true,
      squareAccessToken: true,
      squareRefreshToken: true,
      squareAchAccessToken: true,
    },
  });

  let scanned = 0;
  let wouldEncrypt = 0;
  let alreadyCurrent = 0;
  let empty = 0;
  let updated = 0;
  let errors = 0;

  for (const owner of owners) {
    scanned += 1;
    const data: Record<string, string> = {};
    let rowNeedsWrite = false;

    for (const field of OWNER_PAYMENT_SECRET_FIELDS) {
      const raw = owner[field];
      if (!raw?.trim()) {
        empty += 1;
        continue;
      }

      const isCipher = looksEncryptedPaymentSecret(raw);
      if (isCipher && !rotating) {
        alreadyCurrent += 1;
        continue;
      }

      const plain = decryptPaymentSecret(raw);
      if (!plain) {
        console.error(`[abort] owner=${owner.id} field=${field} could not decrypt`);
        errors += 1;
        process.exitCode = 1;
        return;
      }
      const sealed = encryptPaymentSecret(plain);
      if (!sealed || !looksEncryptedPaymentSecret(sealed)) {
        console.error(`[abort] owner=${owner.id} field=${field} encrypt failed`);
        errors += 1;
        process.exitCode = 1;
        return;
      }
      data[field] = sealed;
      rowNeedsWrite = true;
      wouldEncrypt += 1;
    }

    if (!rowNeedsWrite) continue;

    if (apply) {
      await prisma.salonOwner.update({
        where: { id: owner.id },
        data,
      });
      updated += 1;
      console.log(`[applied] owner=${owner.id} fields=${Object.keys(data).join(",")}`);
    } else {
      console.log(`[dry-run] owner=${owner.id} would encrypt: ${Object.keys(data).join(",")}`);
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: apply ? "apply" : "dry-run",
        rotating,
        scanned,
        wouldEncrypt,
        alreadyCurrent,
        emptyFields: empty,
        updated,
        errors,
      },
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
