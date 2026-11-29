import type { TenantCheckoutMethod } from "@/lib/payment-options";
import { formatCollectionMethod } from "@/lib/payment-options";

export type PortalCheckoutMethod = TenantCheckoutMethod;

export function splitPortalCheckoutMethods(methods: PortalCheckoutMethod[]) {
  const cashEnabled = methods.includes("CASH");
  const onlineMethods = methods.filter((m): m is Exclude<PortalCheckoutMethod, "CASH"> => m !== "CASH");
  return { cashEnabled, onlineMethods };
}

/** Prefer online checkout when available; cash when that is the only option. */
export function pickDefaultPortalCheckoutMethod(
  methods: PortalCheckoutMethod[],
  opts?: { pendingCashReport?: boolean },
): PortalCheckoutMethod {
  const { cashEnabled, onlineMethods } = splitPortalCheckoutMethods(methods);
  if (opts?.pendingCashReport && onlineMethods.length > 0) {
    return onlineMethods[0];
  }
  if (onlineMethods.length > 0) return onlineMethods[0];
  if (cashEnabled) return "CASH";
  return methods[0] ?? "STRIPE";
}

export function renterCheckoutMethodLabel(method: PortalCheckoutMethod): string {
  switch (method) {
    case "CASH":
      return "Cash at the salon";
    case "STRIPE":
      return "Debit or credit card";
    case "ACH":
      return "Bank account (ACH)";
    case "SQUARE":
      return "Card via Square";
    default:
      return formatCollectionMethod(method);
  }
}

export function renterCheckoutMethodHint(
  method: PortalCheckoutMethod,
  _achProvider?: "stripe" | null,
): string {
  switch (method) {
    case "CASH":
      return "Tell your owner you paid or will pay cash. They confirm before the invoice is marked paid.";
    case "STRIPE":
      return "Secure card checkout through Stripe.";
    case "ACH":
      return "Link a US bank account through Stripe. Payments typically take 1–3 business days to process.";
    case "SQUARE":
      return "Pay with card through Square's secure checkout.";
    default:
      return "";
  }
}

/** Short copy for the “Pay online” route when multiple online methods are available. */
export function renterOnlineCheckoutRouteHint(
  methods: Exclude<PortalCheckoutMethod, "CASH">[],
): string {
  if (methods.length === 0) return "";
  if (methods.length === 1) return renterCheckoutMethodHint(methods[0]);
  const parts = methods.map((m) => {
    switch (m) {
      case "STRIPE":
        return "card";
      case "ACH":
        return "bank transfer";
      case "SQUARE":
        return "Square";
      default:
        return formatCollectionMethod(m).toLowerCase();
    }
  });
  if (parts.length === 2) {
    return `Pay with ${parts[0]} or ${parts[1]} — pick your method below.`;
  }
  return `Pay with ${parts.slice(0, -1).join(", ")}, or ${parts[parts.length - 1]} — pick your method below.`;
}

export function isOnlinePortalCheckoutMethod(method: string): boolean {
  return method === "SQUARE" || method === "STRIPE" || method === "ACH";
}
