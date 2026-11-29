import { isSettlingAchPayment, type InvoicePaymentSettlingLike } from "@/lib/invoice-settling-payment";

type InvoicePaymentDisplayRow = InvoicePaymentSettlingLike & {
  id: string;
  method: string;
  createdAt: string;
  note?: string | null;
  stripePaymentIntentId?: string | null;
};

export function formatPaymentRowStatusSuffix(payment: InvoicePaymentDisplayRow): string {
  const rs = (payment.recordStatus || "CONFIRMED").toUpperCase();
  const status = (payment.stripeStatus || "").toLowerCase();

  if (rs === "CONFIRMED") return "";
  if (rs === "CANCELED") return " · Canceled";
  if (rs === "FAILED") return " · Did not complete";
  if (status === "processing") return " · Bank transfer processing";
  if (status === "requires_action" || status === "requires_confirmation") {
    return " · Awaiting bank confirmation";
  }
  if (status === "requires_payment_method") return " · Checkout not finished";
  if (rs === "PENDING") return " · Pending";
  return "";
}

export function invoiceHasSettlingAch(payments: InvoicePaymentDisplayRow[]): boolean {
  return payments.some(isSettlingAchPayment);
}

/** Hide duplicate abandoned checkout rows; keep confirmed, in-flight ACH, and one recent attempt. */
export function filterInvoicePaymentsForDisplay<T extends InvoicePaymentDisplayRow>(payments: T[]): T[] {
  if (!payments.length) return [];

  const sorted = [...payments].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

  const confirmed = sorted.filter((p) => (p.recordStatus || "CONFIRMED").toUpperCase() === "CONFIRMED");
  const canceled = sorted.filter((p) => (p.recordStatus || "").toUpperCase() === "CANCELED");
  const inFlight = sorted.filter((p) => {
    const rs = (p.recordStatus || "").toUpperCase();
    if (rs !== "PENDING") return false;
    const status = (p.stripeStatus || "").toLowerCase();
    return status === "processing" || status === "requires_action" || status === "requires_confirmation";
  });

  if (confirmed.length > 0) {
    const seen = new Set<string>();
    const merged = [...inFlight, ...confirmed].filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    });
    return merged.slice(0, 4);
  }

  // After undoing a mistaken recording, briefly show the canceled row so owners see it cleared.
  if (canceled.length > 0 && inFlight.length === 0) {
    return [canceled[0]!];
  }

  if (inFlight.length > 0) {
    return [inFlight[0]!];
  }

  const pending = sorted.filter((p) => (p.recordStatus || "").toUpperCase() === "PENDING");
  if (pending.length > 0) {
    return [pending[0]!];
  }

  const failed = sorted.filter((p) => (p.recordStatus || "").toUpperCase() === "FAILED");
  if (failed.length > 1) {
    return [failed[0]!];
  }

  return sorted.slice(0, 3);
}

export function countHiddenAbandonedAttempts(payments: InvoicePaymentDisplayRow[]): number {
  const visible = new Set(filterInvoicePaymentsForDisplay(payments).map((p) => p.id));
  return payments.filter((p) => !visible.has(p.id)).length;
}
