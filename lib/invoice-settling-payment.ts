import type { Prisma } from "@/generated/prisma/client";

export type InvoicePaymentSettlingLike = {
  amount: number;
  method: string;
  recordStatus?: string | null;
  stripePaymentIntentId?: string | null;
  stripeStatus?: string | null;
};

/** Stripe ACH statuses where the renter has paid but settlement is still in flight (1–3 business days). */
const ACH_SETTLING_STRIPE_STATUSES = new Set([
  "processing",
  "requires_confirmation",
  "requires_action",
]);

export function isSettlingAchPayment(payment: InvoicePaymentSettlingLike): boolean {
  if ((payment.recordStatus || "CONFIRMED").toUpperCase() !== "PENDING") return false;
  if ((payment.method || "").toUpperCase() !== "ACH") return false;
  if (!payment.stripePaymentIntentId?.trim()) return false;
  const status = (payment.stripeStatus || "").toLowerCase();
  return ACH_SETTLING_STRIPE_STATUSES.has(status);
}

export function invoiceHasSettlingAchPayment(payments: InvoicePaymentSettlingLike[]): boolean {
  return payments.some(isSettlingAchPayment);
}

/** Prisma filter — invoice has ACH in transit; skip overdue marks and dunning. */
export const invoiceHasSettlingAchPaymentWhere: Prisma.PaymentListRelationFilter = {
  some: {
    recordStatus: "PENDING",
    method: "ACH",
    stripePaymentIntentId: { not: null },
    stripeStatus: { in: ["processing", "requires_confirmation", "requires_action"] },
  },
};
