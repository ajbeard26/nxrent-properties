/** Fire-and-forget Benefits click log. Navigation must not wait on this. */
export function logBenefitClick(
  variant: "owner" | "renter",
  input: { target: "viator" | "trip" | "trip-hotels"; city?: string | null; tab?: string | null; productCode?: string | null },
) {
  const path = variant === "owner" ? "/api/benefits/clicks" : "/api/portal/benefits/clicks";
  void fetch(path, {
    method: "POST",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      target: input.target,
      city: input.city ?? null,
      tab: input.tab ?? null,
      productCode: input.productCode ?? null,
    }),
  }).catch(() => {});
}
