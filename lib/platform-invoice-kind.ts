import { isQualifyingOwnerPlanCyclePayment } from "@/lib/owner-plan-invoice-qualify";

export type PlatformInvoiceKind = "full" | "proration" | "open" | "other";

/**
 * Separate a real NXRENT plan renewal from a mid-cycle proration.
 * A $0.78 subscription_update must not be labeled as the last full payment.
 */
export function classifyPlatformInvoice(input: {
  status: string | null | undefined;
  billingReason: string | null | undefined;
  amountPaidCents: number;
  amountDueCents: number;
  expectedCents: number;
  subscriptionStatus?: string | null;
}): PlatformInvoiceKind {
  const status = (input.status ?? "").trim().toLowerCase();
  const reason = (input.billingReason ?? "").trim().toLowerCase();
  const due = Math.round(Number(input.amountDueCents) || 0);
  const paid = Math.round(Number(input.amountPaidCents) || 0);

  if ((status === "open" || status === "uncollectible") && due > 0) return "open";
  if (status !== "paid" || paid <= 0) return "other";

  const qualifying = isQualifyingOwnerPlanCyclePayment({
    amountPaidCents: paid,
    expectedCents: Math.max(0, Math.round(input.expectedCents)),
    billingReason: input.billingReason,
    stripeSubscriptionStatus: input.subscriptionStatus,
  });
  if (qualifying) return "full";

  const half = Math.floor(Math.max(0, input.expectedCents) * 0.5);
  if (reason === "subscription_update" || paid < Math.max(500, half)) return "proration";
  return "other";
}
