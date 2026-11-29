import type Stripe from "stripe";

/** Expandable Stripe id (string or object with `id`). */
export function stripeExpandableId(
  value: string | { id?: unknown } | null | undefined,
): string | null {
  if (typeof value === "string" && value) return value;
  if (value && typeof value === "object" && "id" in value && value.id != null) {
    return String(value.id);
  }
  return null;
}

/**
 * PaymentIntent id for an Invoice.
 * Stripe SDK v21+ moved `payment_intent` off the Invoice root onto `payments[]`.
 */
export function invoicePaymentIntentId(
  invoice: Stripe.Invoice | null | undefined,
): string | null {
  if (!invoice) return null;

  const payments = (invoice as { payments?: { data?: Stripe.InvoicePayment[] } }).payments
    ?.data;
  for (const row of payments || []) {
    const payment = row.payment as
      | { type?: string; payment_intent?: string | Stripe.PaymentIntent | null }
      | undefined;
    if (!payment) continue;
    if (payment.type === "payment_intent" || payment.payment_intent) {
      const fromPayments = stripeExpandableId(payment.payment_intent);
      if (fromPayments) return fromPayments;
    }
  }

  const legacy = invoice as unknown as { payment_intent?: unknown };
  return stripeExpandableId(
    legacy.payment_intent as string | { id?: unknown } | null | undefined,
  );
}
