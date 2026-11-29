/**
 * Align Stripe owner subscriptions so renewals invoice at midnight America/New_York
 * on the charge calendar day (matches local ownerSubscriptionNextChargeAt anchors).
 *
 * Usage:
 *   npx tsx scripts/migrate-stripe-owner-billing-midnight.ts
 *   npx tsx scripts/migrate-stripe-owner-billing-midnight.ts --apply
 *   npx tsx scripts/migrate-stripe-owner-billing-midnight.ts --apply --email=user@example.com
 *
 * Run order: dry-run on production → --apply on demo → --apply on production.
 */

import "./cron-env";
import Stripe from "stripe";
import { PrismaClient } from "../generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  billingDayStart,
  isOwnerBillingMidnightEt,
  resolveOwnerNextSubscriptionCharge,
} from "@/lib/owner-subscription-next-charge";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is not set");
}
const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter, log: ["error"] });

const MIN_AHEAD_MS = 2 * 60 * 1000;

/** Avoid `@/lib/stripe-server` — it imports `server-only` prisma and breaks under tsx. */
async function getStripe(): Promise<Stripe | null> {
  const fromEnv = process.env.NXRENT_STRIPE_SECRET_KEY || process.env.STRIPE_SECRET_KEY || "";
  const fromDb = await prisma.systemConfig
    .findUnique({ where: { key: "platform.stripe.secret_key" } })
    .then((r) => r?.value || "");
  const key = fromDb || fromEnv;
  if (!key) return null;
  return new Stripe(key, { timeout: 20_000, maxNetworkRetries: 1 });
}

function hasFlag(name: string) {
  return process.argv.includes(name);
}

function emailArg(): string | null {
  const raw = process.argv.find((a) => a.startsWith("--email="));
  return raw ? raw.slice("--email=".length).trim().toLowerCase() : null;
}

function getSubPeriodEnd(sub: Stripe.Subscription): Date | null {
  const raw = sub.items?.data?.[0]?.current_period_end;
  return typeof raw === "number" ? new Date(raw * 1000) : null;
}

function getTrialEnd(sub: Stripe.Subscription): Date | null {
  return typeof sub.trial_end === "number" ? new Date(sub.trial_end * 1000) : null;
}

async function main() {
  const apply = hasFlag("--apply");
  const email = emailArg();
  const stripe = await getStripe();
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
      stripeSubscriptionId: true,
      stripeSubscriptionStatus: true,
    },
  });

  let unchanged = 0;
  let updated = 0;
  let dbSynced = 0;
  let skipped = 0;
  let failed = 0;

  const now = new Date();

  for (const owner of owners) {
    const subId = owner.stripeSubscriptionId?.trim();
    if (!subId) {
      skipped += 1;
      continue;
    }

    try {
      const sub = await stripe.subscriptions.retrieve(subId, { expand: ["items"] });
      const status = (sub.status || "").toLowerCase();
      const periodEnd = getSubPeriodEnd(sub);
      const trialEnd = getTrialEnd(sub);

      const chargeSeed =
        status === "trialing" && trialEnd
          ? trialEnd
          : periodEnd ??
            resolveOwnerNextSubscriptionCharge({
              createdAt: owner.createdAt,
              ownerSubscriptionNextChargeAt: owner.ownerSubscriptionNextChargeAt,
            }).at;

      const target = billingDayStart(chargeSeed);
      const targetUnix = Math.floor(target.getTime() / 1000);
      const alreadyAligned =
        (status === "trialing" && trialEnd && isOwnerBillingMidnightEt(trialEnd)) ||
        (periodEnd && isOwnerBillingMidnightEt(periodEnd));

      const dbNext = billingDayStart(
        owner.ownerSubscriptionNextChargeAt ??
          resolveOwnerNextSubscriptionCharge({
            createdAt: owner.createdAt,
            ownerSubscriptionNextChargeAt: owner.ownerSubscriptionNextChargeAt,
          }).at,
      );

      if (!apply) {
        if (alreadyAligned) {
          unchanged += 1;
          console.log(`[dry-run] OK ${owner.email} already midnight ET (${target.toISOString()})`);
        } else if (target.getTime() >= now.getTime() + MIN_AHEAD_MS) {
          updated += 1;
          console.log(
            `[dry-run] WOULD update ${owner.email} status=${status} → ${target.toISOString()} (trial_end → midnight ET)`,
          );
        } else if (periodEnd && periodEnd.getTime() > now.getTime() && target.getTime() <= now.getTime()) {
          updated += 1;
          console.log(
            `[dry-run] WOULD catch-up charge ${owner.email} (past midnight ET, period still open until ${periodEnd.toISOString()})`,
          );
        } else {
          skipped += 1;
          console.log(
            `[dry-run] SKIP ${owner.email} target=${target.toISOString()} status=${status} (target not safely ahead)`,
          );
        }
        if (owner.ownerSubscriptionNextChargeAt?.getTime() !== dbNext.getTime()) {
          console.log(`[dry-run] WOULD sync DB nextChargeAt ${owner.email} → ${dbNext.toISOString()}`);
        }
        continue;
      }

      if (
        !owner.ownerSubscriptionNextChargeAt ||
        owner.ownerSubscriptionNextChargeAt.getTime() !== dbNext.getTime()
      ) {
        await prisma.salonOwner.update({
          where: { id: owner.id },
          data: { ownerSubscriptionNextChargeAt: dbNext },
        });
        dbSynced += 1;
      }

      if (alreadyAligned) {
        unchanged += 1;
        continue;
      }

      if (status === "trialing") {
        if (target.getTime() < now.getTime() + MIN_AHEAD_MS) {
          skipped += 1;
          console.log(`SKIP ${owner.email}: trial midnight target not ≥2m ahead`);
          continue;
        }
        await stripe.subscriptions.update(subId, {
          trial_end: targetUnix,
          proration_behavior: "none",
        });
        const refreshed = await stripe.subscriptions.retrieve(subId, { expand: ["items"] });
        await prisma.salonOwner.update({
          where: { id: owner.id },
          data: {
            stripeSubscriptionStatus: refreshed.status,
            stripeCurrentPeriodEnd: getSubPeriodEnd(refreshed),
            ownerSubscriptionNextChargeAt: billingDayStart(getTrialEnd(refreshed) ?? target),
          },
        });
        updated += 1;
        console.log(`Updated trial_end ${owner.email} → ${target.toISOString()}`);
        continue;
      }

      if (status === "active" || status === "past_due" || status === "unpaid") {
        // Stripe rejects billing_cycle_anchor timestamps on update (only now|unchanged).
        // Setting trial_end on an active sub moves the next invoice to that instant
        // (briefly status=trialing until then). Catch-up same-day uses anchor=now.
        if (target.getTime() >= now.getTime() + MIN_AHEAD_MS) {
          await stripe.subscriptions.update(subId, {
            trial_end: targetUnix,
            proration_behavior: "none",
            collection_method: "charge_automatically",
          });
        } else if (periodEnd && periodEnd.getTime() > now.getTime()) {
          await stripe.subscriptions.update(subId, {
            billing_cycle_anchor: "now",
            proration_behavior: "none",
            collection_method: "charge_automatically",
          });
        } else {
          skipped += 1;
          console.log(`SKIP ${owner.email}: cannot safely move next invoice to midnight ET`);
          continue;
        }

        const refreshed = await stripe.subscriptions.retrieve(subId, { expand: ["items"] });
        const nextEnd = getTrialEnd(refreshed) ?? getSubPeriodEnd(refreshed);
        await prisma.salonOwner.update({
          where: { id: owner.id },
          data: {
            stripeSubscriptionStatus: refreshed.status,
            stripeCurrentPeriodEnd: getSubPeriodEnd(refreshed),
            ownerSubscriptionNextChargeAt: nextEnd ? billingDayStart(nextEnd) : dbNext,
          },
        });
        updated += 1;
        console.log(
          `Updated ${owner.email} status=${refreshed.status} next=${nextEnd?.toISOString() ?? "n/a"}`,
        );
        continue;
      }

      skipped += 1;
      console.log(`SKIP ${owner.email}: ineligible status=${status}`);
    } catch (e) {
      failed += 1;
      console.error(`FAIL ${owner.email}: ${e instanceof Error ? e.message : e}`);
    }
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        mode: apply ? "apply" : "dry-run",
        total: owners.length,
        updated,
        unchanged,
        dbSynced,
        skipped,
        failed,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((e) => {
    console.error("[migrate-stripe-owner-billing-midnight] Fatal:", e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
