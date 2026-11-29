import "server-only";

import type Stripe from "stripe";
import { getPlatformStripe } from "@/lib/stripe-server";
import { prismaNxrentPlanPayment } from "@/lib/prisma";
import {
  invoicePaymentIntentId,
  stripeExpandableId,
} from "@/lib/stripe-invoice-helpers";

async function resolvePaymentIntentId(
  stripe: Stripe,
  row: {
    stripePaymentIntentId: string | null;
    stripeInvoiceId: string | null;
    stripeCheckoutSessionId: string | null;
  },
): Promise<string | null> {
  const stored = row.stripePaymentIntentId?.trim();
  if (stored) return stored;

  if (row.stripeInvoiceId?.trim()) {
    const invoice = await stripe.invoices.retrieve(row.stripeInvoiceId.trim(), {
      expand: ["payments"],
    });
    const fromInvoice = invoicePaymentIntentId(invoice);
    if (fromInvoice) return fromInvoice;
  }

  if (row.stripeCheckoutSessionId?.trim()) {
    const session = await stripe.checkout.sessions.retrieve(row.stripeCheckoutSessionId.trim());
    return stripeExpandableId(session.payment_intent);
  }

  return null;
}

/**
 * Partial or full refund of a recorded NXRENT owner-plan payment via Stripe.
 * Tracks cumulative refunded cents on the local row.
 */
export async function refundNxrentPlanPayment(opts: {
  paymentId: string;
  amountCents: number;
  reason?: "duplicate" | "fraudulent" | "requested_by_customer";
  note?: string;
}): Promise<
  | {
      ok: true;
      refundId: string;
      refundedCents: number;
      totalRefundedCents: number;
      remainingCents: number;
    }
  | { ok: false; error: string; status: number }
> {
  const amountCents = Math.round(opts.amountCents);
  if (!Number.isFinite(amountCents) || amountCents < 50) {
    return { ok: false, error: "Refund amount must be at least $0.50.", status: 400 };
  }

  const row = await prismaNxrentPlanPayment.findUnique({
    where: { id: opts.paymentId },
    select: {
      id: true,
      amountCents: true,
      refundedCents: true,
      stripePaymentIntentId: true,
      stripeInvoiceId: true,
      stripeCheckoutSessionId: true,
      currency: true,
    },
  });
  if (!row) return { ok: false, error: "Plan payment not found.", status: 404 };

  const already = row.refundedCents ?? 0;
  const remaining = Math.max(0, row.amountCents - already);
  if (remaining < 50) {
    return { ok: false, error: "This payment is already fully refunded.", status: 400 };
  }
  if (amountCents > remaining) {
    return {
      ok: false,
      error: `Only $${(remaining / 100).toFixed(2)} remains refundable on this payment.`,
      status: 400,
    };
  }

  const stripe = await getPlatformStripe();
  if (!stripe) {
    return { ok: false, error: "Platform Stripe is not configured.", status: 503 };
  }

  let paymentIntentId: string | null = null;
  try {
    paymentIntentId = await resolvePaymentIntentId(stripe, row);
  } catch (e) {
    console.error("refundNxrentPlanPayment resolve PI failed", opts.paymentId, e);
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Could not find the Stripe payment for this row.",
      status: 502,
    };
  }
  if (!paymentIntentId) {
    return {
      ok: false,
      error: "No Stripe payment intent found for this plan payment. Refund it in the Stripe dashboard.",
      status: 422,
    };
  }

  try {
    const refund = await stripe.refunds.create({
      payment_intent: paymentIntentId,
      amount: amountCents,
      reason: opts.reason ?? "requested_by_customer",
      metadata: {
        kind: "nxrent_plan_payment_refund",
        nxrentPlanPaymentId: row.id,
        note: (opts.note || "").slice(0, 200),
      },
    });

    const totalRefundedCents = already + (refund.amount ?? amountCents);
    await prismaNxrentPlanPayment.update({
      where: { id: row.id },
      data: {
        refundedCents: totalRefundedCents,
        lastRefundAt: new Date(),
        lastStripeRefundId: refund.id,
        ...(row.stripePaymentIntentId ? {} : { stripePaymentIntentId: paymentIntentId }),
      },
    });

    return {
      ok: true,
      refundId: refund.id,
      refundedCents: refund.amount ?? amountCents,
      totalRefundedCents,
      remainingCents: Math.max(0, row.amountCents - totalRefundedCents),
    };
  } catch (e) {
    console.error("refundNxrentPlanPayment stripe failed", opts.paymentId, e);
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Stripe refund failed.",
      status: 502,
    };
  }
}
