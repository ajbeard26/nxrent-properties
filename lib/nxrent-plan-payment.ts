import type { PlanTier } from "@/generated/prisma/client";
import { formatOwnerPlanLabel } from "@/lib/admin-format";

export type NxrentPlanPaymentSource = "subscription_invoice" | "checkout_one_time";

export function asOwnerPlanTier(raw: string | null | undefined): PlanTier {
  const p = String(raw || "GROWTH").trim().toUpperCase();
  if (p === "SOLO" || p === "GROWTH" || p === "SCALE") return p;
  return "GROWTH";
}

export function shouldRecordNxrentPlanPayment(amountCents: number): boolean {
  return Number.isFinite(amountCents) && amountCents > 0;
}

export function nxrentPlanPaymentSourceLabel(source: string | null | undefined): string {
  if (source === "checkout_one_time") return "Catch-up checkout";
  return "Stripe invoice";
}

export function nxrentPlanPaymentReasonLabel(reason: string | null | undefined): string {
  switch (String(reason || "").trim().toLowerCase()) {
    case "subscription_create":
      return "First plan payment";
    case "subscription_cycle":
      return "Monthly renewal";
    case "subscription_update":
      return "Plan change";
    case "subscription_threshold":
      return "Usage threshold";
    case "manual":
      return "Manual invoice";
    case "checkout_one_time":
      return "Catch-up checkout";
    default:
      return reason?.trim() ? reason.replace(/_/g, " ") : "Plan payment";
  }
}

export function nxrentPlanPaymentHeadline(opts: {
  salonName?: string | null;
  plan?: string | null;
  amountCents: number;
}): string {
  const salon = opts.salonName?.trim() || "Workspace";
  const plan = formatOwnerPlanLabel(opts.plan);
  const amount = (opts.amountCents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  });
  return `${salon} paid ${amount} (${plan})`;
}
