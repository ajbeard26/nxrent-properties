/** True when this URL is Stripe-hosted checkout, portal, or invoice pay. */
export function isStripeHostedPayUrl(raw: string | null | undefined): raw is string {
  const value = raw?.trim();
  if (!value) return false;
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host === "stripe.com" || host.endsWith(".stripe.com");
  } catch {
    return false;
  }
}

/** Payable Stripe invoice URL, or null if the invoice cannot be paid on Stripe. */
export function pickStripeHostedInvoiceUrl(
  invoice:
    | {
        status?: string | null;
        hosted_invoice_url?: string | null;
        amount_due?: number | null;
      }
    | string
    | null
    | undefined,
): string | null {
  if (!invoice || typeof invoice === "string") return null;
  const status = invoice.status?.trim().toLowerCase();
  if (status !== "open" && status !== "uncollectible") return null;
  if (typeof invoice.amount_due === "number" && invoice.amount_due <= 0) return null;
  return isStripeHostedPayUrl(invoice.hosted_invoice_url) ? invoice.hosted_invoice_url : null;
}

/** Draft invoices wait until finalize before Stripe gives a hosted pay URL. */
export function stripeInvoiceNeedsFinalize(
  invoice:
    | {
        status?: string | null;
        amount_due?: number | null;
      }
    | string
    | null
    | undefined,
): boolean {
  if (!invoice || typeof invoice === "string") return false;
  if (invoice.status?.trim().toLowerCase() !== "draft") return false;
  return typeof invoice.amount_due !== "number" || invoice.amount_due > 0;
}

/** Hold-page copy when checkout did not return a Stripe pay URL. */
export function ownerCheckoutOpenError(
  resOk: boolean,
  status: number,
  body: { error?: unknown; url?: unknown },
): string | null {
  if (typeof body.error === "string" && body.error.trim()) return body.error.trim();
  if (isStripeHostedPayUrl(typeof body.url === "string" ? body.url : null) && resOk) return null;
  if (!resOk) {
    if (status === 502 || status === 504) {
      return "Stripe did not answer in time. Wait a few seconds and tap Pay NXRENT plan once.";
    }
    return `Unable to open Stripe (HTTP ${status}). Try again or contact support.`;
  }
  if (!body.url) return "Stripe did not return a pay page. Try again or contact support.";
  return "Pay link was not a Stripe page. Try again or contact support.";
}
