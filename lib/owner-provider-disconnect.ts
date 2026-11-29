/**
 * Prisma update payloads used when an owner disconnects Stripe or Square.
 * Kept pure so Wave 1 tests can assert credential wipe without hitting the DB.
 */

export const SQUARE_DISCONNECT_CLEAR = {
  squareApplicationId: null,
  squareAccessToken: null,
  squareRefreshToken: null,
  squareTokenExpiresAt: null,
  squareLocationId: null,
  squareViaOAuthConnect: false,
  squareAchApplicationId: null,
  squareAchAccessToken: null,
  acceptSquarePayments: false,
  acceptSquareAch: false,
} as const;

export const STRIPE_DISCONNECT_CLEAR = {
  stripePublishableKey: null,
  stripeSecretKey: null,
  stripeWebhookSecret: null,
  acceptStripePayments: false,
  acceptStripeAch: false,
} as const;

/** A timeout or a generic 401 is not proof that access was revoked. */
export function squareRevocationConfirmed(status: number, payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const value = payload as { success?: unknown; errors?: { code?: string }[] };
  return status >= 200 && status < 300 && value.success === true ||
    status >= 400 && status < 500 && Array.isArray(value.errors) && value.errors.some((error) => error.code === "ACCESS_TOKEN_REVOKED");
}
