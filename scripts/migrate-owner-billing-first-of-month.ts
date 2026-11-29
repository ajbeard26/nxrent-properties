/**
 * One-time migration: normalize owner subscription charge dates without
 * advancing unpaid obligations.
 *
 * Rules implemented:
 * - Existing dates are normalized to noon on the same calendar day.
 * - Missing dates are set to trial end, even when trial end is already past.
 * - Banked credits do not move the due date until the owner explicitly applies one.
 *
 * Usage (from repo root; tsx is in devDependencies — use npx or npm script):
 *   npm run migrate:owner-billing-anchors              # dry-run
 *   npm run migrate:owner-billing-anchors:apply        # write DB
 *   npx tsx scripts/migrate-owner-billing-first-of-month.ts --apply
 *
 * Production VPS: run after `npm ci` (needs devDependencies for tsx), or use
 * `npx --yes tsx@4 ...` if node_modules was installed with --omit=dev.
 *
 * Without --apply, this runs as a dry-run and prints what would change.
 */

import "./cron-env";
import { PrismaClient } from "../generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  alignStoredOwnerBillingAnchor,
  ownerBillingTrialEndsAt,
} from "@/lib/owner-subscription-next-charge";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is not set");
}
const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter, log: ["error"] });

function hasFlag(name: string) {
  return process.argv.includes(name);
}

function iso(d: Date | null) {
  return d ? d.toISOString() : "null";
}

async function main() {
  const apply = hasFlag("--apply");
  const now = new Date();

  const owners = await prisma.salonOwner.findMany({
    where: {
      closureRequestedAt: null,
      userId: { not: null },
    },
    select: {
      id: true,
      email: true,
      createdAt: true,
      referralCreditBalanceMonths: true,
      ownerSubscriptionNextChargeAt: true,
      workspaceStanding: true,
    },
  });

  let unchanged = 0;
  let updated = 0;
  let wouldUpdate = 0;

  for (const o of owners) {
    const trialEnd = ownerBillingTrialEndsAt(o.createdAt);

    let next: Date;
    if (o.ownerSubscriptionNextChargeAt) {
      next = alignStoredOwnerBillingAnchor(o.ownerSubscriptionNextChargeAt, o.createdAt);
    } else {
      next = trialEnd;
    }

    const prev = o.ownerSubscriptionNextChargeAt ? new Date(o.ownerSubscriptionNextChargeAt) : null;
    const prevIso = prev ? prev.toISOString() : null;
    const nextIso = next.toISOString();

    if (prevIso === nextIso) {
      unchanged += 1;
      continue;
    }

    if (!apply) {
      wouldUpdate += 1;
      continue;
    }

    await prisma.salonOwner.update({
      where: { id: o.id },
      data: { ownerSubscriptionNextChargeAt: next },
    });
    updated += 1;
  }

  const total = owners.length;
  if (!apply) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          mode: "dry-run",
          total,
          wouldUpdate,
          unchanged,
          now: iso(now),
        },
        null,
        2,
      ),
    );
  } else {
    console.log(
      JSON.stringify(
        {
          ok: true,
          mode: "apply",
          total,
          updated,
          unchanged,
          now: iso(now),
        },
        null,
        2,
      ),
    );
  }
}

main()
  .catch((e) => {
    console.error("[migrate-owner-billing-first-of-month] Fatal:", e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
