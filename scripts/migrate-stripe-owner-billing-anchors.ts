/**
 * Align Stripe owner subscriptions to bill on the 1st after the configured trial.
 *
 * Usage:
 *   npx tsx scripts/migrate-stripe-owner-billing-anchors.ts
 *   npx tsx scripts/migrate-stripe-owner-billing-anchors.ts --apply
 *   npx tsx scripts/migrate-stripe-owner-billing-anchors.ts --apply --email=user@example.com
 */

import "./cron-env";
import { PrismaClient } from "../generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { getPlatformStripe } from "@/lib/stripe-server";
import {
  alignStoredOwnerBillingAnchor,
  resolveOwnerNextSubscriptionCharge,
} from "@/lib/owner-subscription-next-charge";
import { alignOwnerStripeSubscriptionAnchor, stripeSubscriptionRenewsOnFirst } from "@/lib/owner-stripe-subscription-anchor";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is not set");
}
const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter, log: ["error"] });

function hasFlag(name: string) {
  return process.argv.includes(name);
}

function emailArg(): string | null {
  const raw = process.argv.find((a) => a.startsWith("--email="));
  return raw ? raw.slice("--email=".length).trim().toLowerCase() : null;
}

async function main() {
  const apply = hasFlag("--apply");
  const email = emailArg();
  const stripe = await getPlatformStripe();
  if (!stripe) {
    throw new Error("Stripe is not configured on this host");
  }

  const owners = await prisma.salonOwner.findMany({
    where: {
      closureRequestedAt: null,
      stripeSubscriptionId: { not: null },
      ...(email ? { email } : {}),
    },
    select: {
      id: true,
      email: true,
      createdAt: true,
      ownerSubscriptionNextChargeAt: true,
      referralCreditBalanceMonths: true,
      stripeSubscriptionId: true,
      stripeSubscriptionStatus: true,
    },
  });

  let unchanged = 0;
  let aligned = 0;
  let dbUpdated = 0;
  let failed = 0;

  for (const owner of owners) {
    const dbNext = resolveOwnerNextSubscriptionCharge({
      createdAt: owner.createdAt,
      ownerSubscriptionNextChargeAt: owner.ownerSubscriptionNextChargeAt,
    }).at;
    const normalizedDb = alignStoredOwnerBillingAnchor(dbNext, owner.createdAt);

    if (!apply) {
      try {
        const sub = await stripe.subscriptions.retrieve(owner.stripeSubscriptionId!);
        if (stripeSubscriptionRenewsOnFirst(sub)) {
          unchanged += 1;
        } else {
          aligned += 1;
          const target = alignStoredOwnerBillingAnchor(
            resolveOwnerNextSubscriptionCharge({
              createdAt: owner.createdAt,
              ownerSubscriptionNextChargeAt: owner.ownerSubscriptionNextChargeAt,
            }).at,
            owner.createdAt,
          );
          console.log(`[dry-run] WOULD align Stripe ${owner.email} → ${target.toISOString()}`);
        }
      } catch (e) {
        failed += 1;
        console.log(`[dry-run] FAIL ${owner.email}: ${e instanceof Error ? e.message : e}`);
      }
      continue;
    }

    if (
      !owner.ownerSubscriptionNextChargeAt ||
      owner.ownerSubscriptionNextChargeAt.getTime() !== normalizedDb.getTime()
    ) {
      await prisma.salonOwner.update({
        where: { id: owner.id },
        data: { ownerSubscriptionNextChargeAt: normalizedDb },
      });
      dbUpdated += 1;
    }

    const fresh = await prisma.salonOwner.findUnique({
      where: { id: owner.id },
      select: {
        id: true,
        createdAt: true,
        ownerSubscriptionNextChargeAt: true,
        referralCreditBalanceMonths: true,
        stripeSubscriptionId: true,
        stripeSubscriptionStatus: true,
      },
    });
    if (!fresh) continue;

    const result = await alignOwnerStripeSubscriptionAnchor(stripe, fresh);
    if (!result.ok) {
      failed += 1;
      console.error(`FAIL ${owner.email}: ${result.error}`);
      continue;
    }
    if (result.aligned) {
      aligned += 1;
      console.log(`Aligned ${owner.email} → ${result.anchorIso}`);
    } else {
      unchanged += 1;
    }
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        mode: apply ? "apply" : "dry-run",
        total: owners.length,
        stripeAligned: aligned,
        dbUpdated,
        unchanged,
        failed,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((e) => {
    console.error("[migrate-stripe-owner-billing-anchors] Fatal:", e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
