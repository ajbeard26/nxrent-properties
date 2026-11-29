/**
 * Harmony Hair (contact@harmonyhairco.com): collect founding Growth ~$33 renewal,
 * refund the tiny ~$0.78 proration invoice, restore standing + next charge,
 * and email receipt + workspace-restored (+ refund notice when applicable).
 *
 * Dry-run (default):
 *   npx tsx scripts/repair-harmony-tiny-invoice.ts
 *
 * Apply on production VPS:
 *   npx tsx scripts/repair-harmony-tiny-invoice.ts --apply
 *
 * Optional:
 *   --email=other@example.com
 *   --skip-emails   (charge/refund/restore only)
 */
import "./cron-env";
import nodemailer from "nodemailer";
import Stripe from "stripe";
import { PrismaClient } from "../generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { getSubscriptionPeriodEnd } from "@/lib/owner-plan-charge-stripe";
import {
  addBillingMonths,
  billingDayStart,
  resolveOwnerNextChargeAfterStripePayment,
} from "@/lib/owner-subscription-next-charge";
import { computeOwnerRenewalAmountCentsForInterval } from "@/lib/owner-subscription-renewal-amount";
import { normalizeBillingInterval } from "@/lib/billing-interval";
import { ownerPlanAdvanceMonths } from "@/lib/owner-plan-invoice-qualify";
import { ownerPlanCatchupCycleKey } from "@/lib/owner-plan-catchup-key";
import { stripeIdempotencyKey } from "@/lib/stripe-idempotency";
import { invoicePaymentIntentId, stripeExpandableId } from "@/lib/stripe-invoice-helpers";
import { syncOwnerStripeSubscriptionDiscount } from "@/lib/owner-stripe-checkout-discount";
import { unsealPlatformConfigSecret } from "@/lib/platform-payment-secrets";
import { isRestorableAutoPaymentStanding } from "@/lib/owner-billing-standing-constants";

const DEFAULT_EMAIL = "contact@harmonyhairco.com";
const TINY_MAX_CENTS = 200; // treat paid invoices under $2 as the bad proration
const EXPECTED_SLACK_CENTS = 150; // accept a collected renewal within $1.50 of list-after-discount

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter, log: ["error"] });

function hasFlag(name: string) {
  return process.argv.includes(name);
}

function emailArg(): string {
  const raw = process.argv.find((a) => a.startsWith("--email="));
  return (raw ? raw.slice("--email=".length).trim() : DEFAULT_EMAIL).toLowerCase();
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function planLabel(plan: string | null | undefined): string {
  const p = String(plan || "GROWTH").toUpperCase();
  if (p === "SOLO") return "Starter";
  if (p === "SCALE") return "Scale";
  return "Growth";
}

function usd(cents: number): string {
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  });
}

async function getStripe(): Promise<Stripe> {
  const fromEnv = process.env.NXRENT_STRIPE_SECRET_KEY || process.env.STRIPE_SECRET_KEY || "";
  const fromDbRaw = await prisma.systemConfig
    .findUnique({ where: { key: "platform.stripe.secret_key" } })
    .then((r) => r?.value || "");
  const key = unsealPlatformConfigSecret(fromDbRaw) || fromEnv.trim();
  if (!key) throw new Error("Platform Stripe secret key is not configured");
  return new Stripe(key, { timeout: 30_000, maxNetworkRetries: 1 });
}

function inExpectedBand(cents: number, expectedCents: number): boolean {
  return cents >= expectedCents - EXPECTED_SLACK_CENTS && cents <= expectedCents + EXPECTED_SLACK_CENTS;
}

function chargeOrPiOf(inv: Stripe.Invoice): {
  charge?: string;
  payment_intent?: string;
} {
  const raw = inv as Stripe.Invoice & {
    charge?: string | { id?: string } | null;
    payment_intent?: string | { id?: string } | null;
  };
  const charge =
    typeof raw.charge === "string"
      ? raw.charge
      : raw.charge && typeof raw.charge === "object" && raw.charge.id
        ? raw.charge.id
        : undefined;
  const payment_intent =
    invoicePaymentIntentId(inv) ||
    (typeof raw.payment_intent === "string"
      ? raw.payment_intent
      : raw.payment_intent && typeof raw.payment_intent === "object" && raw.payment_intent.id
        ? raw.payment_intent.id
        : undefined) ||
    undefined;
  return { ...(charge ? { charge } : {}), ...(payment_intent ? { payment_intent } : {}) };
}

/** Stripe API 2025+ keeps the payment on invoice.payments, which list() does not include. */
async function resolveRefundTarget(
  stripe: Stripe,
  inv: Stripe.Invoice,
): Promise<{ charge?: string; payment_intent?: string }> {
  const direct = chargeOrPiOf(inv);
  if (direct.charge || direct.payment_intent) return direct;

  const full = await stripe.invoices.retrieve(inv.id, { expand: ["payments"] });
  const expanded = chargeOrPiOf(full);
  if (expanded.charge || expanded.payment_intent) return expanded;

  const listed = await stripe.invoicePayments.list({ invoice: inv.id, limit: 5 });
  for (const row of listed.data) {
    if (row.status !== "paid") continue;
    const charge = stripeExpandableId(row.payment?.charge);
    const payment_intent = stripeExpandableId(row.payment?.payment_intent);
    if (charge || payment_intent) {
      return {
        ...(charge ? { charge } : {}),
        ...(payment_intent ? { payment_intent } : {}),
      };
    }
  }
  return {};
}

type MoneyPreview = { amount_due: number; total: number } | { error: string };

type BillingQuote = {
  cancelAtPeriodEnd: boolean;
  cancelAt: string | null;
  paused: boolean;
  priceCents: number;
  quantity: number;
  priceInterval: string | null;
  discounts: Array<{ id: string; percentOff: number | null; amountOff: number | null }>;
  recurringCents: number;
  customerBalance: number;
  /** Recurring price after the Stripe customer balance. Negative balance is a credit. */
  balanceAdjustedCents: number;
  /** Cycle reset with cancel_at cleared. This is the renewal Stripe would collect. */
  cycleResetPreview: MoneyPreview;
  /**
   * Raw invoice item for expectedCents. A customer-level coupon discounts this again,
   * so $16.50 here is not the subscription renewal.
   */
  invoiceItemPreview: MoneyPreview;
  readyToCharge: boolean;
  note: string;
};

function couponRefOf(discount: unknown): unknown {
  if (!discount || typeof discount !== "object") return null;
  const row = discount as { coupon?: unknown; source?: { coupon?: unknown } };
  return row.source?.coupon ?? row.coupon ?? null;
}

async function readDiscount(
  stripe: Stripe,
  discount: unknown,
): Promise<{ id: string; percentOff: number | null; amountOff: number | null }> {
  const couponRef = couponRefOf(discount);
  if (couponRef && typeof couponRef === "object") {
    const coupon = couponRef as {
      id?: string;
      percent_off?: number | null;
      amount_off?: number | null;
    };
    return {
      id: coupon.id ?? "coupon",
      percentOff: coupon.percent_off ?? null,
      amountOff: coupon.amount_off ?? null,
    };
  }
  if (typeof couponRef === "string" && couponRef) {
    const coupon = await stripe.coupons.retrieve(couponRef);
    return {
      id: coupon.id,
      percentOff: coupon.percent_off ?? null,
      amountOff: coupon.amount_off ?? null,
    };
  }
  const id =
    discount && typeof discount === "object" && "id" in discount
      ? String((discount as { id?: unknown }).id ?? "discount")
      : "discount";
  return { id, percentOff: null, amountOff: null };
}

function recurringAfterDiscounts(
  unitCents: number,
  quantity: number,
  discounts: Array<{ percentOff: number | null; amountOff: number | null }>,
): number {
  let cents = Math.round(unitCents * Math.max(1, quantity));
  for (const discount of discounts) {
    if (discount.percentOff) cents = Math.round(cents * (1 - discount.percentOff / 100));
    if (discount.amountOff) cents -= discount.amountOff;
  }
  return Math.max(0, cents);
}

async function previewInvoiceItem(
  stripe: Stripe,
  customerId: string,
  amountCents: number,
): Promise<MoneyPreview> {
  try {
    const preview = await stripe.invoices.createPreview({
      customer: customerId,
      invoice_items: [
        {
          amount: amountCents,
          currency: "usd",
          description: "NXRENT founding renewal",
        },
      ],
    });
    return { amount_due: preview.amount_due ?? 0, total: preview.total ?? 0 };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

async function previewUpcomingCycle(
  stripe: Stripe,
  subscriptionId: string,
): Promise<MoneyPreview> {
  try {
    const preview = await stripe.invoices.createPreview({
      subscription: subscriptionId,
      subscription_details: {
        billing_cycle_anchor: "now",
        proration_behavior: "none",
        // cancel_at is why Stripe currently reports no upcoming invoice.
        cancel_at: "",
      },
    });
    return { amount_due: preview.amount_due ?? 0, total: preview.total ?? 0 };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** Price the renewal from the subscription itself when Stripe has no upcoming invoice. */
async function loadBillingQuote(
  stripe: Stripe,
  subscriptionId: string,
  expectedCents: number,
): Promise<BillingQuote> {
  let sub: Stripe.Subscription;
  try {
    sub = await stripe.subscriptions.retrieve(subscriptionId, {
      expand: ["discounts", "discounts.source.coupon", "items.data.price"],
    });
  } catch {
    sub = await stripe.subscriptions.retrieve(subscriptionId, {
      expand: ["discounts", "items.data.price"],
    });
  }
  const item = sub.items?.data?.[0];
  const price = item?.price;
  const priceCents =
    price && typeof price === "object" ? Number(price.unit_amount ?? 0) : 0;
  const quantity = item?.quantity ?? 1;
  const priceInterval =
    price && typeof price === "object" ? (price.recurring?.interval ?? null) : null;
  const discounts = await Promise.all(
    (sub.discounts ?? []).map((discount) => readDiscount(stripe, discount)),
  );
  const recurringCents = recurringAfterDiscounts(priceCents, quantity, discounts);
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const customer = await stripe.customers.retrieve(customerId);
  const customerBalance = customer.deleted ? 0 : (customer.balance ?? 0);
  const balanceAdjustedCents = Math.max(0, recurringCents + customerBalance);
  const invoiceItemPreview = await previewInvoiceItem(stripe, customerId, expectedCents);
  const cycleResetPreview = await previewUpcomingCycle(stripe, subscriptionId);
  const cancelAt =
    typeof sub.cancel_at === "number" ? new Date(sub.cancel_at * 1000).toISOString() : null;
  const priceOk =
    inExpectedBand(recurringCents, expectedCents) &&
    inExpectedBand(balanceAdjustedCents, expectedCents);
  const cycleDue = "amount_due" in cycleResetPreview ? cycleResetPreview.amount_due : null;
  // A preview amount outside the band blocks the charge. A preview error does not,
  // when the live price and customer balance already match — cancel_at suppresses upcoming invoices.
  const previewBlocks = cycleDue != null && !inExpectedBand(cycleDue, expectedCents);
  const readyToCharge = priceOk && !previewBlocks;
  const note = readyToCharge
    ? cancelAt
      ? "Subscription is scheduled to cancel at period end. Apply clears cancel_at and resets the cycle in one update. Renewal amount is recurringCents."
      : "Discounted Stripe price and customer balance match the expected renewal."
    : previewBlocks
      ? `Cycle-reset preview would collect ${cycleDue}¢, expected ${expectedCents}¢. Not charging.`
      : "Discounted Stripe price does not match the expected renewal. Not charging.";

  return {
    cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
    cancelAt,
    paused: Boolean(sub.pause_collection),
    priceCents,
    quantity,
    priceInterval,
    discounts,
    recurringCents,
    customerBalance,
    balanceAdjustedCents,
    cycleResetPreview,
    invoiceItemPreview,
    readyToCharge,
    note,
  };
}

async function loadTinyInvoiceFacts(
  stripe: Stripe,
  invoiceId: string,
): Promise<{
  refundTarget: { charge?: string; payment_intent?: string };
  subtotal: number | null;
  total: number | null;
  amount_due: number | null;
  starting_balance: number | null;
  ending_balance: number | null;
  lines: Array<{ description: string | null; amount: number }>;
}> {
  const full = await stripe.invoices.retrieve(invoiceId, { expand: ["payments", "lines"] });
  let refundTarget = chargeOrPiOf(full);
  if (!refundTarget.charge && !refundTarget.payment_intent) {
    refundTarget = await resolveRefundTarget(stripe, full);
  }
  return {
    refundTarget,
    subtotal: full.subtotal ?? null,
    total: full.total ?? null,
    amount_due: full.amount_due ?? null,
    starting_balance: full.starting_balance ?? null,
    ending_balance: full.ending_balance ?? null,
    lines: (full.lines?.data ?? []).map((line) => ({
      description: line.description ?? null,
      amount: line.amount,
    })),
  };
}

const NEAR_PERIOD_END_MS = 3 * 24 * 60 * 60 * 1000;

async function subscriptionPaymentMethod(stripe: Stripe, sub: Stripe.Subscription): Promise<string> {
  const fromSub = stripeExpandableId(sub.default_payment_method);
  if (fromSub) return fromSub;
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const customer = await stripe.customers.retrieve(customerId, {
    expand: ["invoice_settings.default_payment_method"],
  });
  if (!customer.deleted) {
    const fromCustomer = stripeExpandableId(customer.invoice_settings?.default_payment_method);
    if (fromCustomer) return fromCustomer;
  }
  const cards = await stripe.paymentMethods.list({
    customer: customerId,
    type: "card",
    limit: 1,
  });
  const card = cards.data[0]?.id;
  if (!card) throw new Error("No card on file for this Stripe customer.");
  return card;
}

async function finalizeAndPay(
  stripe: Stripe,
  invoice: Stripe.Invoice,
  paymentMethod: string,
): Promise<Stripe.Invoice> {
  let current = invoice;
  if (current.status === "draft") {
    current = await stripe.invoices.finalizeInvoice(current.id);
  }
  if (current.status !== "paid" && (current.amount_due ?? 0) > 0) {
    current = await stripe.invoices.pay(current.id, { payment_method: paymentMethod });
  }
  return current;
}

/**
 * The Oct 17 cycle reset did not create an invoice: the anchor is already today,
 * so Stripe kept the $0.78 invoice as latest. Bill the founding amount directly,
 * and push a still-due period end out so it cannot charge the same month again.
 */
async function collectHarmonyRenewal(opts: {
  stripe: Stripe;
  subscriptionId: string;
  ownerId: string;
  expectedCents: number;
  cycleKey: string;
  clearCancel: "cancel_at" | "period_end" | undefined;
}): Promise<{
  paidInvoice: Stripe.Invoice;
  amountPaid: number;
  invoiceId: string;
  customerId: string;
}> {
  let sub = await opts.stripe.subscriptions.retrieve(opts.subscriptionId, {
    expand: ["latest_invoice", "default_payment_method", "items.data.price"],
  });
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const previousInvoiceId =
    typeof sub.latest_invoice === "string" ? sub.latest_invoice : sub.latest_invoice?.id;
  const paymentMethod = await subscriptionPaymentMethod(opts.stripe, sub);

  const existing = await opts.stripe.invoices.list({ customer: customerId, limit: 12 });
  const already = existing.data.find(
    (inv) =>
      inv.metadata?.kind === "nxrent_harmony_renewal" &&
      inv.metadata?.cycleKey === opts.cycleKey &&
      (inv.status === "paid" || inv.status === "open" || inv.status === "draft"),
  );
  if (already) {
    console.log(`[repair-harmony] Reusing renewal invoice ${already.id} (${already.status})…`);
    const paidInvoice = await finalizeAndPay(opts.stripe, already, paymentMethod);
    return {
      paidInvoice,
      amountPaid: paidInvoice.amount_paid ?? 0,
      invoiceId: paidInvoice.id,
      customerId,
    };
  }

  if (opts.clearCancel === "cancel_at" && sub.cancel_at) {
    console.log("[repair-harmony] Clearing cancel_at without proration…");
    sub = await opts.stripe.subscriptions.update(
      opts.subscriptionId,
      { cancel_at: "", proration_behavior: "none" },
      { idempotencyKey: stripeIdempotencyKey("harmonyclearcancel", opts.ownerId) },
    );
  } else if (opts.clearCancel === "period_end" && sub.cancel_at_period_end) {
    console.log("[repair-harmony] Clearing cancel_at_period_end without proration…");
    sub = await opts.stripe.subscriptions.update(
      opts.subscriptionId,
      { cancel_at_period_end: false, proration_behavior: "none" },
      { idempotencyKey: stripeIdempotencyKey("harmonyclearperiod", opts.ownerId) },
    );
  }

  console.log("[repair-harmony] Resetting the billing cycle and invoicing immediately…");
  try {
    const updated = await opts.stripe.subscriptions.update(
      opts.subscriptionId,
      {
        billing_cycle_anchor: "now",
        proration_behavior: "always_invoice",
        collection_method: "charge_automatically",
      },
      {
        idempotencyKey: stripeIdempotencyKey(
          "harmonyanchor",
          `${opts.ownerId}-${opts.cycleKey}`,
        ),
      },
    );
    const latestId =
      typeof updated.latest_invoice === "string"
        ? updated.latest_invoice
        : updated.latest_invoice?.id;
    if (latestId && latestId !== previousInvoiceId) {
      const latest = await finalizeAndPay(
        opts.stripe,
        await opts.stripe.invoices.retrieve(latestId),
        paymentMethod,
      );
      const amountPaid = latest.amount_paid ?? latest.amount_due ?? 0;
      console.log(
        `[repair-harmony] Cycle reset invoice ${latest.id} status=${latest.status} amount=${amountPaid}`,
      );
      if (inExpectedBand(amountPaid, opts.expectedCents)) {
        await deferNearPeriodEnd(opts.stripe, opts.subscriptionId, opts.ownerId, opts.cycleKey);
        return { paidInvoice: latest, amountPaid, invoiceId: latest.id, customerId };
      }
      if (latest.status === "paid" && amountPaid > 0) {
        return { paidInvoice: latest, amountPaid, invoiceId: latest.id, customerId };
      }
      if (latest.status === "open" || latest.status === "draft") {
        await opts.stripe.invoices.voidInvoice(latest.id).catch(() => {});
      }
    }
    console.log(
      `[repair-harmony] Cycle reset left latest invoice ${latestId ?? "none"} unchanged.`,
    );
  } catch (e) {
    console.log(
      `[repair-harmony] Cycle reset did not invoice (${e instanceof Error ? e.message : String(e)}).`,
    );
  }

  const afterReset = await opts.stripe.invoices.list({
    subscription: opts.subscriptionId,
    limit: 5,
  });
  const freshSince = Math.floor(Date.now() / 1000) - 15 * 60;
  const fresh = afterReset.data.find(
    (inv) => inv.id !== previousInvoiceId && inv.created >= freshSince,
  );
  if (fresh && (fresh.status === "paid" || fresh.status === "open" || fresh.status === "draft")) {
    const paidInvoice = await finalizeAndPay(opts.stripe, fresh, paymentMethod);
    const amountPaid = paidInvoice.amount_paid ?? paidInvoice.amount_due ?? 0;
    console.log(
      `[repair-harmony] Cycle reset created ${paidInvoice.id} amount=${amountPaid}`,
    );
    if (inExpectedBand(amountPaid, opts.expectedCents)) {
      await deferNearPeriodEnd(opts.stripe, opts.subscriptionId, opts.ownerId, opts.cycleKey);
      return { paidInvoice, amountPaid, invoiceId: paidInvoice.id, customerId };
    }
    if (paidInvoice.status === "open" || paidInvoice.status === "draft") {
      await opts.stripe.invoices.voidInvoice(paidInvoice.id).catch(() => {});
    }
    console.log("[repair-harmony] That invoice is not the renewal. Creating the $33 invoice instead.");
  }

  console.log(`[repair-harmony] Creating a ${opts.expectedCents}¢ renewal invoice…`);
  await opts.stripe.invoiceItems.create(
    {
      customer: customerId,
      amount: opts.expectedCents,
      currency: "usd",
      description: "NXRENT Growth founding renewal",
      discountable: false,
      metadata: {
        kind: "nxrent_harmony_renewal",
        ownerId: opts.ownerId,
        cycleKey: opts.cycleKey,
      },
    },
    { idempotencyKey: stripeIdempotencyKey("harmonyitem", `${opts.ownerId}-${opts.cycleKey}`) },
  );
  let invoice = await opts.stripe.invoices.create(
    {
      customer: customerId,
      auto_advance: true,
      collection_method: "charge_automatically",
      pending_invoice_items_behavior: "include",
      default_payment_method: paymentMethod,
      discounts: "",
      metadata: {
        kind: "nxrent_harmony_renewal",
        ownerId: opts.ownerId,
        cycleKey: opts.cycleKey,
      },
    },
    { idempotencyKey: stripeIdempotencyKey("harmonyinv", `${opts.ownerId}-${opts.cycleKey}`) },
  );
  invoice = await finalizeAndPay(opts.stripe, invoice, paymentMethod);
  const amountPaid = invoice.amount_paid ?? 0;
  if (inExpectedBand(amountPaid, opts.expectedCents)) {
    await deferNearPeriodEnd(opts.stripe, opts.subscriptionId, opts.ownerId, opts.cycleKey);
  }
  return {
    paidInvoice: invoice,
    amountPaid,
    invoiceId: invoice.id,
    customerId,
  };
}

/** A period that still ends within 3 days would invoice this month again. */
async function deferNearPeriodEnd(
  stripe: Stripe,
  subscriptionId: string,
  ownerId: string,
  cycleKey: string,
) {
  const sub = await stripe.subscriptions.retrieve(subscriptionId, {
    expand: ["items.data.price"],
  });
  const periodEnd = getSubscriptionPeriodEnd(sub);
  if (!periodEnd || periodEnd.getTime() >= Date.now() + NEAR_PERIOD_END_MS) {
    console.log(
      `[repair-harmony] Next period end ${periodEnd?.toISOString() ?? "unknown"} is not due immediately.`,
    );
    return;
  }
  const trialEnd = addBillingMonths(new Date(), 1);
  console.log(
    `[repair-harmony] Deferring the next subscription invoice from ${periodEnd.toISOString()} to ${trialEnd.toISOString()}.`,
  );
  await stripe.subscriptions.update(
    subscriptionId,
    {
      trial_end: Math.floor(trialEnd.getTime() / 1000),
      proration_behavior: "none",
    },
    { idempotencyKey: stripeIdempotencyKey("harmonydefer", `${ownerId}-${cycleKey}`) },
  );
}

type SmtpBundle = {
  transporter: ReturnType<typeof nodemailer.createTransport>;
  from: string;
};

async function loadSmtp(): Promise<SmtpBundle | null> {
  const rows = await prisma.systemConfig.findMany({
    where: {
      key: {
        in: [
          "smtp_enabled",
          "smtp_host",
          "smtp_port",
          "smtp_secure",
          "smtp_security_mode",
          "smtp_user",
          "smtp_pass",
          "smtp_from_name",
          "smtp_from_email",
        ],
      },
    },
  });
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  if (map.smtp_enabled !== "true") return null;
  const host = map.smtp_host?.trim();
  const user = map.smtp_user?.trim();
  const pass = map.smtp_pass ?? "";
  const fromEmail = map.smtp_from_email?.trim() || "hello@nxrent.com";
  const fromName = map.smtp_from_name?.trim() || "NXRENT";
  const port = map.smtp_port ? parseInt(map.smtp_port, 10) : 465;
  const mode = (map.smtp_security_mode ?? "").trim().toUpperCase();
  const secure =
    mode === "SSL_TLS" ? true : mode === "STARTTLS" ? false : port === 465 || map.smtp_secure === "true";
  const requireTLS = mode === "STARTTLS";
  if (!host || !user) return null;
  return {
    from: `"${fromName}" <${fromEmail}>`,
    transporter: nodemailer.createTransport({
      host,
      port,
      secure,
      ...(requireTLS ? { requireTLS: true } : {}),
      auth: { user, pass },
      connectionTimeout: 20_000,
      greetingTimeout: 20_000,
      socketTimeout: 30_000,
    }),
  };
}

async function sendAndLog(opts: {
  smtp: SmtpBundle;
  ownerId: string;
  to: string;
  subject: string;
  type: string;
  html: string;
}): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  try {
    const info = await opts.smtp.transporter.sendMail({
      from: opts.smtp.from,
      to: opts.to,
      subject: opts.subject,
      html: opts.html,
    });
    await prisma.emailLog.create({
      data: {
        ownerId: opts.ownerId,
        to: opts.to,
        subject: opts.subject,
        type: opts.type,
        status: "sent",
      },
    });
    return { ok: true, messageId: info.messageId };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await prisma.emailLog
      .create({
        data: {
          ownerId: opts.ownerId,
          to: opts.to,
          subject: opts.subject,
          type: opts.type,
          status: "failed",
          error,
        },
      })
      .catch(() => {});
    return { ok: false, error };
  }
}

async function main() {
  const apply = hasFlag("--apply");
  const skipEmails = hasFlag("--skip-emails");
  const email = emailArg();
  console.log(`[repair-harmony] start apply=${apply} skipEmails=${skipEmails} email=${email}`);

  const owner = await prisma.salonOwner.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: {
      id: true,
      email: true,
      name: true,
      salonName: true,
      selectedPlan: true,
      billingInterval: true,
      foundingDiscountApplied: true,
      foundingDiscountPercent: true,
      referralDiscountAmount: true,
      referralCreditBalanceMonths: true,
      createdAt: true,
      workspaceStanding: true,
      workspaceStandingNote: true,
      closureRequestedAt: true,
      ownerSubscriptionNextChargeAt: true,
      stripeSubscriptionId: true,
      stripeSubscriptionStatus: true,
      stripeCurrentPeriodEnd: true,
      stripeCustomerIdPlatform: true,
      user: { select: { email: true } },
    },
  });
  if (!owner) throw new Error(`Owner not found for ${email}`);
  if (!owner.stripeSubscriptionId) throw new Error("Owner has no stripeSubscriptionId");

  const notifyTo = owner.user?.email?.trim() || owner.email?.trim() || "";
  const interval = normalizeBillingInterval(owner.billingInterval);
  const intervalMonths = ownerPlanAdvanceMonths(interval);
  const expectedCents = computeOwnerRenewalAmountCentsForInterval(owner, interval);
  const previousStanding =
    owner.workspaceStanding === "SUSPENDED" ? "SUSPENDED" : "PAYMENT_REQUIRED";
  const restorable =
    !owner.closureRequestedAt &&
    isRestorableAutoPaymentStanding(owner.workspaceStanding, owner.workspaceStandingNote);

  const nxrentPlanPayment = (
    prisma as unknown as {
      nxrentPlanPayment: {
        findMany: (args: unknown) => Promise<
          Array<{
            id: string;
            amountCents: number;
            paidAt: Date;
            stripeInvoiceId: string | null;
            billingReason: string | null;
          }>
        >;
        findUnique: (args: unknown) => Promise<{ id: string } | null>;
        create: (args: unknown) => Promise<{ id: string }>;
      };
    }
  ).nxrentPlanPayment;

  const recentLedger = await nxrentPlanPayment.findMany({
    where: { ownerId: owner.id },
    orderBy: { paidAt: "desc" },
    take: 6,
  });

  const stripe = await getStripe();
  const sub = await stripe.subscriptions.retrieve(owner.stripeSubscriptionId, {
    expand: ["latest_invoice", "default_payment_method"],
  });
  const invoices = await stripe.invoices.list({
    subscription: owner.stripeSubscriptionId,
    limit: 12,
  });

  const tinyPaid = invoices.data.find(
    (inv) =>
      inv.status === "paid" &&
      (inv.amount_paid ?? 0) > 0 &&
      (inv.amount_paid ?? 0) <= TINY_MAX_CENTS,
  );
  const openRenewal = invoices.data.find(
    (inv) =>
      (inv.status === "open" || inv.status === "uncollectible") &&
      (inv.amount_due ?? 0) >= Math.floor(expectedCents * 0.5),
  );
  const tinyFacts = tinyPaid ? await loadTinyInvoiceFacts(stripe, tinyPaid.id) : null;
  const billingQuote = await loadBillingQuote(stripe, owner.stripeSubscriptionId, expectedCents);

  console.log(
    JSON.stringify(
      {
        owner: {
          id: owner.id,
          email: owner.email,
          salonName: owner.salonName,
          plan: owner.selectedPlan,
          interval,
          expectedCents,
          standing: owner.workspaceStanding,
          note: owner.workspaceStandingNote,
          restorable,
          nextChargeAt: owner.ownerSubscriptionNextChargeAt?.toISOString() ?? null,
          stripeStatus: owner.stripeSubscriptionStatus,
          subId: owner.stripeSubscriptionId,
        },
        stripeLive: {
          status: sub.status,
          periodEnd: getSubscriptionPeriodEnd(sub)?.toISOString() ?? null,
        },
        tinyPaid: tinyPaid
          ? {
              id: tinyPaid.id,
              number: tinyPaid.number,
              amount_paid: tinyPaid.amount_paid,
              billing_reason: tinyPaid.billing_reason,
              refundTarget: tinyFacts?.refundTarget ?? null,
              subtotal: tinyFacts?.subtotal ?? null,
              total: tinyFacts?.total ?? null,
              amount_due: tinyFacts?.amount_due ?? null,
              starting_balance: tinyFacts?.starting_balance ?? null,
              ending_balance: tinyFacts?.ending_balance ?? null,
              lines: tinyFacts?.lines ?? [],
            }
          : null,
        billingQuote,
        openRenewal: openRenewal
          ? {
              id: openRenewal.id,
              number: openRenewal.number,
              status: openRenewal.status,
              amount_due: openRenewal.amount_due,
              billing_reason: openRenewal.billing_reason,
            }
          : null,
        recentLedger: recentLedger.map((p) => ({
          amountCents: p.amountCents,
          paidAt: p.paidAt.toISOString(),
          invoice: p.stripeInvoiceId,
          reason: p.billingReason,
        })),
        emails: skipEmails
          ? []
          : [
              "owner_subscription_receipt (~$33)",
              "owner_workspace_restored (if was hold/suspend)",
              "owner_tiny_proration_refund_notice (if $0.78 refunded)",
            ],
        notifyTo: notifyTo || null,
        plan: apply
          ? "APPLY: clear cancel_at and reset the cycle in one update when recurringCents is ~3300, refund the $0.78 stub, restore ACTIVE, send emails"
          : "DRY_RUN only. readyToCharge follows recurringCents and customer balance. invoiceItemPreview can show $16.50 because a raw invoice item is discounted a second time; that number is not the renewal.",
      },
      null,
      2,
    ),
  );

  if (!apply) {
    console.log("[repair-harmony] Dry run complete.");
    return;
  }

  // 1) Collect founding renewal (~$33)
  let paidInvoice: Stripe.Invoice | null = null;
  let amountPaid = 0;
  let invoiceId: string | undefined;
  let customerId =
    owner.stripeCustomerIdPlatform ||
    (typeof sub.customer === "string" ? sub.customer : sub.customer.id);

  if (openRenewal) {
    const due = openRenewal.amount_due ?? 0;
    if (!inExpectedBand(due, expectedCents)) {
      throw new Error(
        `Open invoice ${openRenewal.id} is ${due}¢, expected ${expectedCents}¢. Not paying it.`,
      );
    }
    console.log(`[repair-harmony] Paying open invoice ${openRenewal.id}…`);
    paidInvoice = await stripe.invoices.pay(openRenewal.id);
    amountPaid = paidInvoice.amount_paid ?? 0;
    invoiceId = paidInvoice.id;
  } else {
    console.log("[repair-harmony] Syncing founding coupon without proration…");
    const synced = await syncOwnerStripeSubscriptionDiscount(stripe, {
      id: owner.id,
      selectedPlan: owner.selectedPlan,
      foundingDiscountApplied: owner.foundingDiscountApplied,
      foundingDiscountPercent: owner.foundingDiscountPercent,
      referralDiscountAmount: owner.referralDiscountAmount,
      stripeSubscriptionId: owner.stripeSubscriptionId,
    });
    if (!synced.ok) {
      throw new Error(synced.error || "Could not sync founding coupon");
    }

    const quote = await loadBillingQuote(stripe, owner.stripeSubscriptionId, expectedCents);
    console.log(`[repair-harmony] Billing quote ${JSON.stringify(quote)}`);
    if (!quote.readyToCharge) {
      const previewDue =
        "amount_due" in quote.cycleResetPreview ? quote.cycleResetPreview.amount_due : "n/a";
      throw new Error(
        `Not charging. Stripe recurring is ${quote.recurringCents}¢, customer balance ${quote.customerBalance}¢, cycle-reset preview ${previewDue}¢, expected ${expectedCents}¢. No charge, refund, or restore was done.`,
      );
    }

    const last = recentLedger.find((p) => p.amountCents >= 500) ?? null;
    const charged = await collectHarmonyRenewal({
      stripe,
      subscriptionId: owner.stripeSubscriptionId,
      ownerId: owner.id,
      expectedCents,
      cycleKey: ownerPlanCatchupCycleKey(last?.paidAt ?? null),
      clearCancel: quote.cancelAt ? "cancel_at" : quote.cancelAtPeriodEnd ? "period_end" : undefined,
    });
    paidInvoice = charged.paidInvoice;
    amountPaid = charged.amountPaid;
    invoiceId = charged.invoiceId;
    customerId = charged.customerId || customerId;
  }

  if (!inExpectedBand(amountPaid, expectedCents)) {
    const createdRecently =
      typeof paidInvoice?.created === "number" &&
      paidInvoice.created >= Math.floor(Date.now() / 1000) - 60 * 60;
    const isThisRepair = paidInvoice?.metadata?.kind === "nxrent_harmony_renewal";
    if (paidInvoice && amountPaid > 0 && invoiceId && invoiceId !== tinyPaid?.id && (createdRecently || isThisRepair)) {
      const target = await resolveRefundTarget(stripe, paidInvoice);
      if (target.charge || target.payment_intent) {
        const refund = await stripe.refunds.create(
          {
            ...(target.charge
              ? { charge: target.charge }
              : { payment_intent: target.payment_intent! }),
            amount: amountPaid,
            reason: "duplicate",
            metadata: {
              kind: "nxrent_harmony_unexpected_amount_refund",
              ownerId: owner.id,
              invoiceId,
            },
          },
          { idempotencyKey: `harmony-unexpected-${invoiceId}` },
        );
        throw new Error(
          `Collected ${amountPaid}¢, expected ${expectedCents}¢. Refunded as ${refund.id}. Standing was not changed.`,
        );
      }
    }
    throw new Error(
      `Collected amount ${amountPaid} is outside ${expectedCents}¢ ± ${EXPECTED_SLACK_CENTS}¢ — aborting before refund/restore`,
    );
  }

  // 2) Refund tiny proration so net for the glitch is ~$0 and cycle is full $33
  let refundId: string | null = null;
  if (tinyPaid) {
    const target = tinyFacts?.refundTarget ?? (await resolveRefundTarget(stripe, tinyPaid));
    if (!target.charge && !target.payment_intent) {
      console.warn(
        `[repair-harmony] Tiny invoice ${tinyPaid.id} has no charge/PI — skip refund`,
      );
    } else {
      console.log(
        `[repair-harmony] Refunding tiny ${JSON.stringify(target)} (${tinyPaid.amount_paid}¢)…`,
      );
      const refund = await stripe.refunds.create(
        {
          ...(target.charge
            ? { charge: target.charge }
            : { payment_intent: target.payment_intent! }),
          amount: tinyPaid.amount_paid ?? undefined,
          reason: "duplicate",
          metadata: {
            kind: "nxrent_harmony_tiny_proration_refund",
            ownerId: owner.id,
            invoiceId: tinyPaid.id,
          },
        },
        { idempotencyKey: `harmony-tiny-refund-${tinyPaid.id}` },
      );
      refundId = refund.id;
      console.log(`[repair-harmony] Refunded ${refund.amount}¢ → ${refund.id}`);
    }
  } else {
    console.log("[repair-harmony] No tiny paid invoice found to refund");
  }

  // 3) Refresh sub + snap next charge / standing
  const subAfter = await stripe.subscriptions.retrieve(owner.stripeSubscriptionId, {
    expand: ["items"],
  });
  const periodEnd = getSubscriptionPeriodEnd(subAfter);
  const paidAt =
    paidInvoice && typeof paidInvoice.status_transitions?.paid_at === "number"
      ? new Date(paidInvoice.status_transitions.paid_at * 1000)
      : new Date();
  const dueSeed = owner.ownerSubscriptionNextChargeAt ?? paidAt;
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

  if (invoiceId) {
    const existing = await nxrentPlanPayment.findUnique({
      where: { stripeInvoiceId: invoiceId },
      select: { id: true },
    });
    if (!existing) {
      const plan = String(owner.selectedPlan || "GROWTH").toUpperCase();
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
    }
  }

  const shouldRestore =
    restorable ||
    owner.workspaceStanding === "PAYMENT_REQUIRED" ||
    owner.workspaceStanding === "SUSPENDED";

  await prisma.salonOwner.update({
    where: { id: owner.id },
    data: {
      stripeSubscriptionStatus: subAfter.status,
      stripeCurrentPeriodEnd: periodEnd,
      ownerSubscriptionNextChargeAt: nextChargeAt,
      ...(shouldRestore
        ? {
            workspaceStanding: "ACTIVE",
            workspaceStandingNote: null,
            workspaceStandingSetAt: new Date(),
          }
        : {}),
    },
  });

  const emailResults: Record<string, unknown> = {};
  if (!skipEmails) {
    if (!notifyTo) {
      emailResults.error = "No owner email to notify";
    } else {
      const smtp = await loadSmtp();
      if (!smtp) {
        emailResults.error = "SMTP disabled or incomplete in Admin → Email";
      } else {
        const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://nxrent.com").replace(
          /\/$/,
          "",
        );
        const salon = owner.salonName?.trim() || "your workspace";
        const first = (owner.name?.trim().split(/\s+/)[0] || "there").replace(/[<>]/g, "");
        const amountLabel = usd(amountPaid);
        const nextBillLabel = nextChargeAt.toLocaleDateString("en-US", {
          weekday: "long",
          month: "long",
          day: "numeric",
          year: "numeric",
        });
        const paidOnLabel = paidAt.toLocaleDateString("en-US", {
          weekday: "long",
          month: "long",
          day: "numeric",
          year: "numeric",
        });
        const receiptKey = invoiceId ? `[NXRENT#${invoiceId}]` : "";
        const receiptSubject = receiptKey
          ? `${receiptKey} NXRENT payment receipt — ${amountLabel}`
          : `NXRENT payment receipt — ${amountLabel} for ${salon}`;

        emailResults.receipt = await sendAndLog({
          smtp,
          ownerId: owner.id,
          to: notifyTo,
          subject: receiptSubject,
          type: "owner_subscription_receipt",
          html: `
            <div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#111827;">
              <h1 style="font-size:20px;margin:0 0 16px;">Payment received — thank you.</h1>
              <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
                Hi ${escapeHtml(first)} — we received your NXRENT subscription payment for
                <strong>${escapeHtml(salon)}</strong>.
              </p>
              <p style="margin:0 0 8px;font-size:14px;color:#374151;"><strong>Plan:</strong> ${escapeHtml(planLabel(owner.selectedPlan))}</p>
              <p style="margin:0 0 8px;font-size:14px;color:#374151;"><strong>Amount paid:</strong> ${escapeHtml(amountLabel)}</p>
              <p style="margin:0 0 8px;font-size:14px;color:#374151;"><strong>Paid on:</strong> ${escapeHtml(paidOnLabel)}</p>
              ${
                paidInvoice?.number
                  ? `<p style="margin:0 0 8px;font-size:14px;color:#374151;"><strong>Invoice #:</strong> ${escapeHtml(paidInvoice.number)}</p>`
                  : ""
              }
              <p style="margin:0 0 16px;font-size:14px;color:#374151;"><strong>Next renewal:</strong> ${escapeHtml(nextBillLabel)}</p>
              <p style="margin:24px 0;">
                <a href="${escapeHtml(appUrl)}/settings?tab=billing"
                   style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:600;">
                  Open billing in Settings
                </a>
              </p>
            </div>
          `,
        });

        if (shouldRestore) {
          const wasHold = previousStanding === "PAYMENT_REQUIRED";
          emailResults.restored = await sendAndLog({
            smtp,
            ownerId: owner.id,
            to: notifyTo,
            subject: `Workspace restored — ${salon}`,
            type: "owner_workspace_restored",
            html: `
              <div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#111827;">
                <h1 style="font-size:20px;margin:0 0 16px;">Hi ${escapeHtml(first)} — workspace restored</h1>
                <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
                  Good news — your workspace <strong>${escapeHtml(salon)}</strong> is active again.
                  ${wasHold ? "The payment hold is lifted." : "The suspension is cleared."}
                  You and your renters have full access.
                </p>
                <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
                  Renters can open their portals and pay as usual. No extra step on your side.
                </p>
                <p style="margin:24px 0;">
                  <a href="${escapeHtml(appUrl)}/dashboard"
                     style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:600;">
                    Go to dashboard
                  </a>
                </p>
              </div>
            `,
          });
        }

        if (refundId && tinyPaid && (tinyPaid.amount_paid ?? 0) > 0) {
          const refundLabel = usd(tinyPaid.amount_paid ?? 0);
          emailResults.refundNotice = await sendAndLog({
            smtp,
            ownerId: owner.id,
            to: notifyTo,
            subject: `${refundLabel} refund issued — NXRENT billing correction`,
            type: "owner_billing_refund_notice",
            html: `
              <div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#111827;">
                <h1 style="font-size:20px;margin:0 0 16px;">Small refund on the way</h1>
                <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
                  Hi ${escapeHtml(first)} — we refunded <strong>${escapeHtml(refundLabel)}</strong>
                  from a tiny mid-cycle proration that should not have been charged.
                </p>
                <p style="margin:0 0 16px;font-size:14px;color:#6b7280;line-height:1.7;">
                  Your founding Growth renewal is <strong>${escapeHtml(amountLabel)}</strong>.
                  The refund should post back to your original payment method in a few business days.
                </p>
                <p style="margin:24px 0;">
                  <a href="${escapeHtml(appUrl)}/settings?tab=billing"
                     style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:600;">
                    Open billing in Settings
                  </a>
                </p>
              </div>
            `,
          });
        }
      }
    }
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        collectedCents: amountPaid,
        invoiceId: invoiceId ?? null,
        refundId,
        tinyRefundCents: tinyPaid?.amount_paid ?? 0,
        netCycleCents: amountPaid - (tinyPaid?.amount_paid ?? 0),
        stripeStatus: subAfter.status,
        nextChargeAt: nextChargeAt.toISOString(),
        workspaceStanding: shouldRestore ? "ACTIVE" : owner.workspaceStanding,
        emails: emailResults,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
