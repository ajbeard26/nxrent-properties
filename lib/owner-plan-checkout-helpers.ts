/** Leftover Checkout attempts that block a fresh Pay NXRENT plan session. */
export function subscriptionShouldCancelBeforeCheckout(
  status: string | null | undefined,
  hasDefaultPaymentMethod: boolean,
): boolean {
  const value = String(status || "").trim().toLowerCase();
  return value === "incomplete" || (value === "trialing" && !hasDefaultPaymentMethod);
}

/** An already-open NXRENT plan on Stripe — do not start a second subscription. */
export function subscriptionBlocksNewCheckout(status: string | null | undefined): boolean {
  const value = String(status || "").trim().toLowerCase();
  return (
    value === "active" ||
    value === "past_due" ||
    value === "unpaid" ||
    value === "paused" ||
    value === "trialing"
  );
}

export function parseOwnerCheckoutJson(raw: string): { error?: unknown; url?: unknown } {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as { error?: unknown; url?: unknown };
  } catch {
    return {};
  }
}
