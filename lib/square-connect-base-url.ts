/**
 * Square Connect API origin for a seller, derived from their Application ID.
 *
 * Each salon stores its own Square credentials; sandbox tokens only work against
 * `connect.squareupsandbox.com` and production tokens only against `connect.squareup.com`.
 * A single server-wide `SQUARE_ENV` is wrong for multi-tenant owner-direct Square.
 *
 * @see https://developer.squareup.com/docs/devtools/sandbox
 */
export function squareConnectBaseUrl(squareApplicationId: string | null | undefined): string {
  const id = (squareApplicationId ?? "").trim().toLowerCase();
  if (!id) {
    return process.env.SQUARE_ENV === "production"
      ? "https://connect.squareup.com"
      : "https://connect.squareupsandbox.com";
  }
  if (id.startsWith("sandbox-") || id.startsWith("sq0idb-")) {
    return "https://connect.squareupsandbox.com";
  }
  if (id.startsWith("sq0idp-")) {
    return "https://connect.squareup.com";
  }
  return process.env.SQUARE_ENV === "production"
    ? "https://connect.squareup.com"
    : "https://connect.squareupsandbox.com";
}
