/**
 * Validates `invoice` / `receipt` query params for the renter portal.
 * Callers must only treat an id as in-scope if it appears on `PortalData` from `/api/portal`.
 */
export function sanitizePortalInvoiceIdParam(raw: string | null | undefined): string | null {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!s || s.length > 36) return null;
  if (!/^[a-z][a-z0-9]{7,34}$/.test(s)) return null;
  return s;
}

export function sanitizePortalReceiptPaymentIdParam(raw: string | null | undefined): string | null {
  return sanitizePortalInvoiceIdParam(raw);
}

/** Renter portal — deep link to payment history row (invoice must appear in scoped `/api/portal` data). */
export function portalPaymentHistoryInvoiceHref(invoiceId: string): string {
  return `/portal/payments/history?invoice=${encodeURIComponent(invoiceId)}`;
}
