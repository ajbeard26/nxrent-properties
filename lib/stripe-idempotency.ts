/** Stable Stripe idempotency key. Same payment row retries the same charge. */
export function stripeIdempotencyKey(namespace: string, id: string): string {
  const scope = namespace.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 24) || "charge";
  const raw = `nxrent-${scope}-${id.trim()}`;
  return raw.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 255);
}
