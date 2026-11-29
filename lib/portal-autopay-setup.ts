import type { PortalCheckoutMethod } from "@/lib/portal-checkout-methods";

type PortalAutopaySetupMethod = Extract<PortalCheckoutMethod, "STRIPE" | "ACH">;

/** Query: `/portal/payments?autopay=1&method=STRIPE|ACH|CARD` */
export function parsePortalAutopaySetupParams(
  params: URLSearchParams,
  allowedMethods: PortalCheckoutMethod[],
): { method: PortalAutopaySetupMethod; enroll: boolean } | null {
  const enroll =
    params.get("autopay") === "1" ||
    params.get("enrollAutopay") === "1" ||
    params.get("enroll") === "1";
  if (!enroll) return null;

  const raw = (params.get("method") || params.get("pay") || "").trim().toUpperCase();
  let method: PortalAutopaySetupMethod | null = null;
  if (raw === "ACH" || raw === "BANK") method = "ACH";
  else if (raw === "STRIPE" || raw === "CARD") method = "STRIPE";

  if (!method) {
    if (allowedMethods.includes("STRIPE")) method = "STRIPE";
    else if (allowedMethods.includes("ACH")) method = "ACH";
    else return null;
  }

  if (!allowedMethods.includes(method)) return null;
  return { method, enroll: true };
}

export function portalAutopaySetupHref(method: PortalAutopaySetupMethod): string {
  return `/portal/payments?autopay=1&method=${method}`;
}

export function stripPortalAutopaySetupParams(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params.toString());
  next.delete("autopay");
  next.delete("enrollAutopay");
  next.delete("enroll");
  next.delete("method");
  next.delete("pay");
  return next;
}
