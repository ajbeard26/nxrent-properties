import { portalPaymentHistoryInvoiceHref } from "@/lib/portal-payment-query";

/** Owner workspace — opens invoice in billing/history (native maps to InvoiceDetail). */
export function ownerInvoiceNotificationHref(
  invoiceId: string,
  opts?: { cashPending?: boolean },
): string {
  const q = new URLSearchParams({ invoice: invoiceId });
  if (opts?.cashPending) q.set("cashPending", "1");
  return `/invoices/history?${q.toString()}`;
}

/** Renter portal — opens payments with optional pay sheet for this invoice. */
export function tenantPaymentNotificationHref(
  invoiceId: string,
  opts?: { openPay?: boolean },
): string {
  const q = new URLSearchParams({ invoice: invoiceId });
  if (opts?.openPay) q.set("pay", "1");
  return `/portal/payments?${q.toString()}`;
}

export { portalPaymentHistoryInvoiceHref };
