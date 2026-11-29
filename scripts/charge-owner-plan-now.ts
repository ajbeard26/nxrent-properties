/**
 * Admin Charge now for one owner (skipped NXRENT plan cycle).
 * Same Stripe charge path as admin UI → repairOwnerPlanBillingCycle.
 *
 * Usage:
 *   npx tsx scripts/charge-owner-plan-now.ts --email=owner@example.com
 *   npx tsx scripts/charge-owner-plan-now.ts --email=owner@example.com --apply
 *
 * Avoids `@/lib/prisma` / repair module (server-only) — uses local Prisma + shared Stripe charge helper.
 */

import "./cron-env";
import Stripe from "stripe";
import { PrismaClient } from "../generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  chargeOwnerPlanMissedCycleOnStripe,
  getSubscriptionPeriodEnd,
} from "@/lib/owner-plan-charge-stripe";
import {
  addBillingMonths,
  billingDayStart,
  resolveOwnerNextChargeAfterStripePayment,
} from "@/lib/owner-subscription-next-charge";
import { invoicePaymentIntentId } from "@/lib/stripe-invoice-helpers";
import { ownerPlanCatchupCycleKey } from "@/lib/owner-plan-catchup-key";
import { normalizeBillingInterval } from "@/lib/billing-interval";
import { ownerPlanAdvanceMonths } from "@/lib/owner-plan-invoice-qualify";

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

async function getStripe(): Promise<Stripe | null> {
  const { unsealPlatformConfigSecret } = await import("@/lib/platform-payment-secrets");
  const fromEnv = process.env.NXRENT_STRIPE_SECRET_KEY || process.env.STRIPE_SECRET_KEY || "";
  const fromDbRaw = await prisma.systemConfig
    .findUnique({ where: { key: "platform.stripe.secret_key" } })
    .then((r) => r?.value || "");
  const key = unsealPlatformConfigSecret(fromDbRaw) || fromEnv.trim();
  if (!key) return null;
  return new Stripe(key, { timeout: 20_000, maxNetworkRetries: 1 });
}

async function main() {
  const apply = hasFlag("--apply");
  const email = emailArg();
  if (!email) {
    throw new Error("Pass --email=owner@example.com");
  }

  console.log(`[charge-owner-plan-now] start apply=${apply} email=${email}`);

  const owner = await prisma.salonOwner.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: {
      id: true,
      email: true,
      salonName: true,
      name: true,
      selectedPlan: true,
      billingInterval: true,
      createdAt: true,
      workspaceStanding: true,
      workspaceStandingNote: true,
      ownerSubscriptionNextChargeAt: true,
      stripeSubscriptionId: true,
      stripeSubscriptionStatus: true,
      stripeCurrentPeriodEnd: true,
    },
  });
  if (!owner) {
    throw new Error(`Owner not found for ${email}`);
  }
  const intervalMonths = ownerPlanAdvanceMonths(
    normalizeBillingInterval(owner.billingInterval),
  );

  const nxrentPlanPayment = (
    prisma as unknown as {
      nxrentPlanPayment: {
        findFirst: (args: unknown) => Promise<{
          paidAt: Date;
          amountCents: number;
          plan: string;
        } | null>;
        findUnique: (args: unknown) => Promise<{ id: string } | null>;
        create: (args: unknown) => Promise<{ id: string }>;
      };
    }
  ).nxrentPlanPayment;

  const last = await nxrentPlanPayment.findFirst({
    where: { ownerId: owner.id, amountCents: { gt: 0 } },
    orderBy: { paidAt: "desc" },
    select: { paidAt: true, amountCents: true, plan: true },
  });

  console.log(
    JSON.stringify(
      {
        mode: apply ? "APPLY" : "DRY_RUN",
        ownerId: owner.id,
        email: owner.email,
        salonName: owner.salonName,
        standing: owner.workspaceStanding,
        note: owner.workspaceStandingNote,
        stripeSubscriptionId: owner.stripeSubscriptionId,
        stripeSubscriptionStatus: owner.stripeSubscriptionStatus,
        stripeCurrentPeriodEnd: owner.stripeCurrentPeriodEnd?.toISOString() ?? null,
        ownerSubscriptionNextChargeAt: owner.ownerSubscriptionNextChargeAt?.toISOString() ?? null,
        lastPaidAt: last?.paidAt.toISOString() ?? null,
        lastPaidCents: last?.amountCents ?? null,
      },
      null,
      2,
    ),
  );

  if (!owner.stripeSubscriptionId?.trim()) {
    throw new Error("Owner has no Stripe subscription to bill");
  }

  const statusLocal = (owner.stripeSubscriptionStatus || "").trim().toLowerCase();
  if (statusLocal === "canceled" || statusLocal === "incomplete_expired") {
    throw new Error(
      "Stripe subscription is canceled. Have the owner re-subscribe, then re-run Charge now if needed.",
    );
  }

  if (!apply) {
    console.log("Dry run only. Re-run with --apply to Charge now.");
    return;
  }

  const stripe = await getStripe();
  if (!stripe) {
    throw new Error("Stripe is not configured on this host");
  }

  const cycleKey = ownerPlanCatchupCycleKey(last?.paidAt ?? null);
  const leaseNow = new Date();
  let releaseLease = false;
  try {
    const claimed = await prisma.salonOwner.updateMany({
      where: {
        id: owner.id,
        OR: [{ planRepairLeaseUntil: null }, { planRepairLeaseUntil: { lt: leaseNow } }],
      },
      data: { planRepairLeaseUntil: new Date(leaseNow.getTime() + 10 * 60 * 1000) },
    });
    if (claimed.count !== 1) {
      throw new Error("A plan repair is already running for this workspace.");
    }
    releaseLease = true;
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String((error as { code?: string }).code) : "";
    if (code !== "P2022") throw error;
    console.error("[charge-owner-plan-now] lease column is not ready");
  }

  try {
  const charged = await chargeOwnerPlanMissedCycleOnStripe({
    stripe,
    subscriptionId: owner.stripeSubscriptionId,
    ownerId: owner.id,
    selectedPlan: owner.selectedPlan,
    lastAmountCents: last?.amountCents ?? null,
    lastPlan: last?.plan ?? null,
    cycleKey,
  });

  if (!charged.ok) {
    if (charged.canceledStatus) {
      await prisma.salonOwner.update({
        where: { id: owner.id },
        data: { stripeSubscriptionStatus: charged.canceledStatus },
      });
    }
    throw new Error(charged.error);
  }

  const { sub, amountPaid, invoiceId, paidInvoice, customerId } = charged;
  const paidAt =
    paidInvoice && typeof paidInvoice.status_transitions?.paid_at === "number"
      ? new Date(paidInvoice.status_transitions.paid_at * 1000)
      : new Date();
  const periodEnd = getSubscriptionPeriodEnd(sub);
  const dueSeed = owner.ownerSubscriptionNextChargeAt ?? last?.paidAt ?? paidAt;
  let nextChargeAt =
    resolveOwnerNextChargeAfterStripePayment(periodEnd, dueSeed, {
      paidAt,
      intervalMonths,
    }) ?? addBillingMonths(billingDayStart(paidAt), intervalMonths);
  if (nextChargeAt.getTime() <= Date.now()) {
    nextChargeAt =
      periodEnd && periodEnd.getTime() > Date.now()
        ? billingDayStart(periodEnd)
        : addBillingMonths(billingDayStart(new Date()), intervalMonths);
  }

  const plan = (last?.plan || owner.selectedPlan || "GROWTH").toUpperCase();
  if (invoiceId) {
    const existing = await nxrentPlanPayment.findUnique({
      where: { stripeInvoiceId: invoiceId },
      select: { id: true },
    });
    if (!existing) {
      await nxrentPlanPayment.create({
        data: {
          ownerId: owner.id,
          amountCents: amountPaid,
          currency: paidInvoice?.currency ?? "usd",
          plan: ["SOLO", "GROWTH", "SCALE"].includes(plan) ? plan : "GROWTH",
          source: "subscription_invoice",
          billingReason: paidInvoice?.billing_reason ?? "manual_catchup",
          stripeInvoiceId: invoiceId,
          stripePaymentIntentId: invoicePaymentIntentId(paidInvoice),
          stripeCustomerId: customerId,
          invoiceNumber: paidInvoice?.number ?? null,
          salonNameSnapshot: owner.salonName,
          paidAt,
        },
      });
      console.log(`[charge-owner-plan-now] recorded NxrentPlanPayment for ${invoiceId}`);
    }
  }

  await prisma.salonOwner.update({
    where: { id: owner.id },
    data: {
      stripeSubscriptionStatus: sub.status,
      stripeCurrentPeriodEnd: periodEnd,
      ownerSubscriptionNextChargeAt: nextChargeAt,
      workspaceStanding: "ACTIVE",
      workspaceStandingNote: null,
      workspaceStandingSetAt: new Date(),
    },
  });

  console.log(
    JSON.stringify(
      {
        charged: true,
        amountPaidCents: amountPaid,
        invoiceId: invoiceId ?? null,
        invoiceStatus: paidInvoice?.status ?? null,
        stripeSubscriptionStatus: sub.status,
        nextChargeAt: nextChargeAt.toISOString(),
        workspaceStanding: "ACTIVE",
      },
      null,
      2,
    ),
  );
  } finally {
    if (releaseLease) {
      await prisma.salonOwner.update({
        where: { id: owner.id },
        data: { planRepairLeaseUntil: null },
      });
    }
  }
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
