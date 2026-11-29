import type Stripe from "stripe";
import { amountForBillingInterval, normalizeBillingInterval, type BillingInterval } from "@/lib/billing-interval";
import { classifyPlatformInvoice, type PlatformInvoiceKind } from "@/lib/platform-invoice-kind";
import { ownerDiscountedMonthlyUsd } from "@/lib/owner-stripe-checkout-discount";
import { isStripeHostedPayUrl, pickStripeHostedInvoiceUrl } from "@/lib/stripe-hosted-pay-url";

type PlatformCardSummary = {
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
};

type PlatformInvoiceRow = {
  id: string;
  number: string | null;
  createdAt: string;
  amountUsd: number;
  status: string;
  kind: PlatformInvoiceKind;
  billingReason: string | null;
  hostedInvoiceUrl: string | null;
  invoicePdfUrl: string | null;
};

export type PlatformBillingSnapshot = {
  available: boolean;
  card: PlatformCardSummary | null;
  invoices: PlatformInvoiceRow[];
  lastFullPayment: { amountUsd: number; createdAt: string; number: string | null } | null;
  openInvoice: PlatformInvoiceRow | null;
  /** Newest paid row, even when it is only a proration. */
  latestPaid: PlatformInvoiceRow | null;
};

type DiscountOwner = {
  id: string;
  selectedPlan: unknown;
  foundingDiscountApplied: boolean;
  foundingDiscountPercent: number;
  referralDiscountAmount: number;
  billingInterval?: string | null;
  stripeSubscriptionStatus?: string | null;
};

function centsToUsd(cents: number) {
  return Math.round(cents) / 100;
}

function cardFromPaymentMethod(pm: Stripe.PaymentMethod | string | null | undefined): PlatformCardSummary | null {
  if (!pm || typeof pm === "string" || pm.type !== "card" || !pm.card?.last4) return null;
  return {
    brand: pm.card.brand || "card",
    last4: pm.card.last4,
    expMonth: pm.card.exp_month,
    expYear: pm.card.exp_year,
  };
}

function lineIsProration(line: Stripe.InvoiceLineItem) {
  return Boolean(
    line.parent?.subscription_item_details?.proration || line.parent?.invoice_item_details?.proration,
  );
}

function expectedRenewalCents(owner: DiscountOwner, interval: BillingInterval) {
  const monthly = ownerDiscountedMonthlyUsd(owner);
  return Math.round(amountForBillingInterval(monthly, interval) * 100);
}

export function renewalAmountUsd(owner: DiscountOwner, interval: BillingInterval) {
  return centsToUsd(expectedRenewalCents(owner, interval));
}

function mapInvoice(
  invoice: Stripe.Invoice,
  expectedCents: number,
  subscriptionStatus: string | null,
): PlatformInvoiceRow | null {
  const status = invoice.status ?? "";
  if (status === "draft") return null;
  const paid = invoice.amount_paid ?? 0;
  const due = invoice.amount_due ?? 0;
  if (status === "void" && paid <= 0 && due <= 0) return null;
  const kind = classifyPlatformInvoice({
    status,
    billingReason: invoice.billing_reason,
    amountPaidCents: paid,
    amountDueCents: due,
    expectedCents,
    subscriptionStatus,
  });
  const amountCents = status === "paid" ? paid : due || invoice.total || 0;
  const pdf = isStripeHostedPayUrl(invoice.invoice_pdf) ? invoice.invoice_pdf : null;
  return {
    id: invoice.id,
    number: invoice.number ?? null,
    createdAt: new Date(invoice.created * 1000).toISOString(),
    amountUsd: centsToUsd(amountCents),
    status,
    kind,
    billingReason: invoice.billing_reason ?? null,
    hostedInvoiceUrl: pickStripeHostedInvoiceUrl(invoice),
    invoicePdfUrl: pdf,
  };
}

export async function loadPlatformBillingSnapshot(
  stripe: Stripe,
  owner: DiscountOwner & {
    stripeCustomerIdPlatform?: string | null;
    stripeSubscriptionId?: string | null;
  },
): Promise<PlatformBillingSnapshot> {
  const empty: PlatformBillingSnapshot = {
    available: false,
    card: null,
    invoices: [],
    lastFullPayment: null,
    openInvoice: null,
    latestPaid: null,
  };

  let customerId = owner.stripeCustomerIdPlatform?.trim() || "";
  let card: PlatformCardSummary | null = null;

  if (owner.stripeSubscriptionId) {
    try {
      const sub = await stripe.subscriptions.retrieve(owner.stripeSubscriptionId, {
        expand: ["default_payment_method"],
      });
      if (!customerId) {
        customerId = typeof sub.customer === "string" ? sub.customer : sub.customer?.id || "";
      }
      card = cardFromPaymentMethod(sub.default_payment_method);
    } catch (err) {
      console.error("[platform-billing-snapshot] subscription", err);
    }
  }

  if (!customerId) return empty;

  if (!card) {
    try {
      const customer = await stripe.customers.retrieve(customerId, {
        expand: ["invoice_settings.default_payment_method"],
      });
      if (!customer.deleted) {
        card = cardFromPaymentMethod(customer.invoice_settings?.default_payment_method);
      }
    } catch (err) {
      console.error("[platform-billing-snapshot] customer", err);
    }
  }

  if (!card) {
    try {
      const methods = await stripe.paymentMethods.list({ customer: customerId, type: "card", limit: 1 });
      card = cardFromPaymentMethod(methods.data[0]);
    } catch (err) {
      console.error("[platform-billing-snapshot] payment method", err);
    }
  }

  const interval = normalizeBillingInterval(owner.billingInterval);
  const expectedCents = expectedRenewalCents(owner, interval);
  let invoices: PlatformInvoiceRow[] = [];
  try {
    const listed = await stripe.invoices.list({ customer: customerId, limit: 12 });
    invoices = listed.data
      .map((invoice) => mapInvoice(invoice, expectedCents, owner.stripeSubscriptionStatus ?? null))
      .filter((row): row is PlatformInvoiceRow => Boolean(row));
  } catch (err) {
    console.error("[platform-billing-snapshot] invoices", err);
  }

  const lastFull = invoices.find((row) => row.kind === "full") ?? null;
  const openInvoice = invoices.find((row) => row.kind === "open") ?? null;
  const latestPaid = invoices.find((row) => row.status === "paid") ?? null;

  return {
    available: true,
    card,
    invoices,
    lastFullPayment: lastFull
      ? { amountUsd: lastFull.amountUsd, createdAt: lastFull.createdAt, number: lastFull.number }
      : null,
    openInvoice,
    latestPaid,
  };
}

export async function previewSubscriptionProration(opts: {
  stripe: Stripe;
  customerId: string;
  subscriptionId: string;
  itemId: string;
  priceId: string;
}): Promise<{ prorationUsd: number } | null> {
  const preview = await opts.stripe.invoices.createPreview({
    customer: opts.customerId,
    subscription: opts.subscriptionId,
    subscription_details: {
      items: [{ id: opts.itemId, price: opts.priceId }],
      proration_behavior: "create_prorations",
    },
  });
  const lines = preview.lines?.data ?? [];
  const prorations = lines.filter(lineIsProration);
  if (!prorations.length) return { prorationUsd: 0 };
  const cents = prorations.reduce((sum, line) => sum + (line.amount ?? 0), 0);
  return { prorationUsd: centsToUsd(cents) };
}
