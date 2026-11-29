import { getSquareOAuthCredentials } from "@/lib/oauth-connect-config";
import { hasSquareConfig, type OwnerPaymentSettings } from "@/lib/payment-options";

/** Owner Square credential layout for renter checkout. */
type OwnerSquareCredentials = {
  squareApplicationId?: string | null;
  squareAccessToken?: string | null;
  squareLocationId?: string | null;
  squareViaOAuthConnect?: boolean;
};

/** Used for UI copy — owner-direct manual vs Connect with Square (OAuth). */
export type SquareCredentialMode = "owner_direct" | "oauth_connect" | "unknown";

function resolveSquareCredentialMode(owner: OwnerSquareCredentials): SquareCredentialMode {
  if (owner.squareViaOAuthConnect) return "oauth_connect";
  if (owner.squareApplicationId?.trim() && hasSquareConfig(owner as OwnerPaymentSettings)) {
    return "owner_direct";
  }
  return "unknown";
}

export async function resolveOwnerSquareCredentialMode(
  owner: OwnerSquareCredentials,
): Promise<SquareCredentialMode> {
  return resolveSquareCredentialMode(owner);
}

/** Application ID for renter card Web Payments SDK. */
export async function resolveSquareCardWebPaymentsApplicationId(
  owner: OwnerSquareCredentials,
): Promise<string | null> {
  if (owner.squareViaOAuthConnect) {
    const { appId } = await getSquareOAuthCredentials();
    return appId || owner.squareApplicationId?.trim() || null;
  }
  return owner.squareApplicationId?.trim() || null;
}
