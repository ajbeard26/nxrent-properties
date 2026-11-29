/**
 * Repair a paid one-time NXRENT plan Checkout that the webhook skipped
 * (e.g. yearly $316.80 before yearly amount handling).
 *
 * Avoids `@/lib/prisma` / email / record modules (`server-only` breaks under tsx).
 *
 * Usage (any one id):
 *   npx tsx scripts/apply-owner-renewal-checkout-session.ts --charge=ch_xxx
 *   npx tsx scripts/apply-owner-renewal-checkout-session.ts --session=cs_xxx
 *   npx tsx scripts/apply-owner-renewal-checkout-session.ts --payment-intent=pi_xxx
 *   … add --apply to write the owner row
 */
import "./cron-env";
import Stripe from "stripe";
import { PrismaClient } from "../generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  amountForBillingInterval,
  normalizeBillingInterval,
  type BillingInterval,
} from "../lib/billing-interval";
import { isRestorableAutoPaymentStanding } from "../lib/owner-billing-standing-constants";
import {
  addBillingMonths,
  billingDayStart,
} from "../lib/owner-subscription-next-charge";
import { computeOwnerRenewalAmountUsd } from "../lib/owner-subscription-renewal-amount";
import { paymentAmountMatchesProcessorCents } from "../lib/payment-settlement-validation";
import { unsealPlatformConfigSecret } from "../lib/platform-payment-secrets";
import { asOwnerPlanTier, shouldRecordNxrentPlanPayment } from "../lib/nxrent-plan-payment";
import { stripeExpandableId } from "../lib/stripe-invoice-helpers";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is not set");
}
const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter, log: ["error"] });

function argValue(args: string[], name: string): string | null {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(`--${name}=`.length).trim() || null : null;
}

async function getStripe(): Promise<Stripe | null> {
  const fromEnv = process.env.NXRENT_STRIPE_SECRET_KEY || process.env.STRIPE_SECRET_KEY || "";
  const fromDbRaw = await prisma.systemConfig
    .findUnique({ where: { key: "platform.stripe.secret_key" } })
    .then((r) => r?.value || "");
  const key = unsealPlatformConfigSecret(fromDbRaw) || fromEnv.trim();
  if (!key) return null;
  return new Stripe(key, { timeout: 20_000, maxNetworkRetries: 1 });
}

async function resolveCheckoutSession(
  stripe: Stripe,
  opts: { sessionId?: string | null; chargeId?: string | null; paymentIntentId?: string | null },
): Promise<Stripe.Checkout.Session> {
  if (opts.sessionId) {
    return stripe.checkout.sessions.retrieve(opts.sessionId);
  }

  let paymentIntentId = opts.paymentIntentId?.trim() || null;
  if (!paymentIntentId && opts.chargeId) {
    const charge = await stripe.charges.retrieve(opts.chargeId);
    paymentIntentId = stripeExpandableId(charge.payment_intent);
    if (!paymentIntentId) {
      throw new Error(`Charge ${opts.chargeId} has no payment_intent`);
    }
    console.log({ chargeId: opts.chargeId, paymentIntentId });
  }

  if (!paymentIntentId) {
    throw new Error("Pass --session=cs_…, --charge=ch_…, or --payment-intent=pi_…");
  }

  const listed = await stripe.checkout.sessions.list({
    payment_intent: paymentIntentId,
    limit: 5,
  });
  const session = listed.data[0];
  if (!session) {
    throw new Error(
      `No Checkout session found for payment_intent=${paymentIntentId}. Open the Payment Intent in Stripe and check Related objects for a cs_… id.`,
    );
  }
  return session;
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const sessionId = argValue(args, "session");
  const chargeId = argValue(args, "charge");
  const paymentIntentId = argValue(args, "payment-intent");

  if (!sessionId && !chargeId && !paymentIntentId) {
    console.error(
      "Usage: npx tsx scripts/apply-owner-renewal-checkout-session.ts --charge=ch_xxx [--apply]\n" +
        "   or: --session=cs_xxx | --payment-intent=pi_xxx",
    );
    process.exit(1);
  }

  const stripe = await getStripe();
  if (!stripe) {
    console.error("Platform Stripe is not configured");
    process.exit(1);
  }

  const session = await resolveCheckoutSession(stripe, {
    sessionId,
    chargeId,
    paymentIntentId,
  });
  const ownerId = String(session.metadata?.ownerId || "").trim();
  const kind = String(session.metadata?.kind || "");
  const interval = normalizeBillingInterval(session.metadata?.billingInterval);
  console.log({
    sessionId: session.id,
    kind,
    payment_status: session.payment_status,
    amount_total: session.amount_total,
    ownerId,
    billingInterval: interval,
  });

  if (kind !== "owner_subscription_renewal") {
    console.error(`Expected metadata.kind=owner_subscription_renewal, got ${kind || "(empty)"}`);
    process.exit(1);
  }
  if (session.payment_status !== "paid") {
    console.error(`Session is not paid (payment_status=${session.payment_status})`);
    process.exit(1);
  }
  if (!ownerId) {
    console.error("Session metadata.ownerId missing");
    process.exit(1);
  }

  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: {
      salonName: true,
      email: true,
      name: true,
      selectedPlan: true,
      workspaceStanding: true,
      workspaceStandingNote: true,
      closureRequestedAt: true,
      foundingDiscountApplied: true,
      foundingDiscountPercent: true,
      referralDiscountAmount: true,
      referralCreditBalanceMonths: true,
      createdAt: true,
      ownerSubscriptionNextChargeAt: true,
      billingInterval: true,
    },
  });
  if (!owner) {
    console.error(`Owner not found: ${ownerId}`);
    process.exit(1);
  }

  const monthly = computeOwnerRenewalAmountUsd(owner);
  const expectedCents = Math.round(amountForBillingInterval(monthly, interval) * 100);
  const paidCents = session.amount_total ?? 0;
  console.log({
    salonName: owner.salonName,
    email: owner.email,
    plan: owner.selectedPlan,
    standing: owner.workspaceStanding,
    expectedCents,
    paidCents,
  });

  if (
    expectedCents <= 0 ||
    paidCents <= 0 ||
    !paymentAmountMatchesProcessorCents(expectedCents / 100, paidCents)
  ) {
    console.error(`Amount mismatch expected=${expectedCents} paid=${paidCents}`);
    process.exit(1);
  }

  const nxrentPlanPayment = (
    prisma as unknown as {
      nxrentPlanPayment: {
        findUnique: (args: {
          where: { stripeCheckoutSessionId: string };
          select: { id: true };
        }) => Promise<{ id: string } | null>;
        create: (args: { data: Record<string, unknown> }) => Promise<unknown>;
      };
    }
  ).nxrentPlanPayment;

  const existingPayment = await nxrentPlanPayment.findUnique({
    where: { stripeCheckoutSessionId: session.id },
    select: { id: true },
  });

  // Idempotent: never advance next bill twice for the same Checkout session.
  if (existingPayment) {
    console.log({
      alreadyApplied: true,
      paymentId: existingPayment.id,
      standing: owner.workspaceStanding,
      nextChargeAt: owner.ownerSubscriptionNextChargeAt?.toISOString() ?? null,
    });
    console.log("This session was already applied — no further changes.");
    return;
  }

  const paidBillDue = owner.ownerSubscriptionNextChargeAt ?? new Date();
  const months = interval === "year" ? 12 : 1;
  const next = billingDayStart(addBillingMonths(paidBillDue, months));
  const restorable =
    !owner.closureRequestedAt &&
    isRestorableAutoPaymentStanding(owner.workspaceStanding, owner.workspaceStandingNote);

  console.log({
    nextChargeAt: next.toISOString(),
    willRestore: restorable,
    apply,
  });

  if (!apply) {
    console.log("Dry-run only. Re-run with --apply to update the owner.");
    return;
  }

  const updateData: {
    ownerSubscriptionNextChargeAt: Date;
    billingInterval: BillingInterval;
    workspaceStanding?: "ACTIVE";
    workspaceStandingNote?: null;
    workspaceStandingSetAt?: Date;
  } = {
    ownerSubscriptionNextChargeAt: next,
    billingInterval: interval,
  };
  if (restorable) {
    updateData.workspaceStanding = "ACTIVE";
    updateData.workspaceStandingNote = null;
    updateData.workspaceStandingSetAt = new Date();
  }

  await prisma.salonOwner.update({
    where: { id: ownerId },
    data: updateData,
  });
  console.log("Updated SalonOwner standing / next charge / billingInterval");

  if (shouldRecordNxrentPlanPayment(paidCents)) {
    // billingReason kept short — column is VarChar(48)
    await nxrentPlanPayment.create({
      data: {
        ownerId,
        amountCents: paidCents,
        currency: "usd",
        plan: asOwnerPlanTier(owner.selectedPlan),
        source: "checkout_one_time",
        billingReason: "checkout_one_time",
        stripeCheckoutSessionId: session.id,
        stripePaymentIntentId: stripeExpandableId(session.payment_intent),
        stripeCustomerId: stripeExpandableId(session.customer),
        salonNameSnapshot: owner.salonName,
        paidAt: new Date(),
      },
    });
    console.log("Recorded NxrentPlanPayment");
  }

  console.log({
    ok: true,
    ownerId,
    nextChargeAt: next.toISOString(),
    restored: restorable,
    amountCents: paidCents,
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });
