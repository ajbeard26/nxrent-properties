/**
 * Platform Stripe webhook (`/api/stripe/webhook`) primarily handles NXRENT SaaS
 * subscriptions. Legacy tenant PaymentIntents are settled only when metadata
 * clearly identifies an invoice + tenant — otherwise the event is ignored.
 */

export function platformWebhookShouldSettleTenantPaymentIntent(metadata: {
  invoiceId?: string | null;
  tenantId?: string | null;
  kind?: string | null;
} | null | undefined): boolean {
  if (!metadata) return false;
  const invoiceId = String(metadata.invoiceId ?? "").trim();
  const tenantId = String(metadata.tenantId ?? "").trim();
  if (!invoiceId || !tenantId) return false;
  const kind = String(metadata.kind ?? "").trim();
  // Explicit SaaS kinds must never settle as renter rent.
  if (kind.startsWith("nxrent_") || kind === "owner_subscription_renewal") {
    return false;
  }
  return true;
}

/** Open portal invoices are always scoped to the session tenant. */
export function portalInvoiceScopedToTenant(
  invoiceTenantId: string,
  sessionTenantId: string,
): boolean {
  return Boolean(invoiceTenantId) && invoiceTenantId === sessionTenantId;
}
