export type InvoiceBulkAction = "cancel" | "archive" | "restore" | "mark_paid";

type InvoiceBulkCandidate = {
  status: string;
  archivedAt: Date | string | null;
  confirmedPaymentTotal: number;
};

/** Server-authoritative eligibility shared by the bulk endpoint and regression tests. */
export function invoiceBulkIneligibilityReason(
  action: InvoiceBulkAction,
  invoice: InvoiceBulkCandidate,
): string | null {
  const status = invoice.status.toUpperCase();
  if (action === "archive") return invoice.archivedAt ? "Invoice is already archived." : null;
  if (action === "restore") return invoice.archivedAt ? null : "Invoice is not archived.";
  if (action === "cancel") {
    if (status === "PAID") return "Paid invoices cannot be canceled.";
    if (status === "VOID" || status === "CANCELED" || status === "CANCELLED") return "Invoice is already canceled.";
    if (invoice.confirmedPaymentTotal > 0.005) return "Invoices with confirmed payments must be handled individually.";
    return null;
  }
  if (invoice.archivedAt) return "Restore the invoice before recording payment.";
  if (status === "PAID") return "Invoice is already paid.";
  if (status === "VOID" || status === "CANCELED" || status === "CANCELLED") return "Canceled invoices cannot be paid.";
  return null;
}
