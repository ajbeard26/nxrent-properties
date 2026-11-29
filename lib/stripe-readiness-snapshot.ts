import type Stripe from "stripe";

/** Best-effort: Stripe capability keys vary by API version and account type. */
function readCapabilityStatus(
  capabilities: Stripe.Account["capabilities"] | null | undefined,
  key: string,
): string | null {
  if (!capabilities || typeof capabilities !== "object") return null;
  const v = (capabilities as Record<string, unknown>)[key];
  return typeof v === "string" ? v : null;
}

function pickUsBankDebitCapability(capabilities: Stripe.Account["capabilities"] | null | undefined): string | null {
  const preferred = ["us_bank_account_payments", "us_bank_account_ach_payments"] as const;
  for (const k of preferred) {
    const s = readCapabilityStatus(capabilities, k);
    if (s) return s;
  }
  if (!capabilities || typeof capabilities !== "object") return null;
  for (const [k, v] of Object.entries(capabilities as Record<string, unknown>)) {
    if (k.toLowerCase().includes("us_bank") && typeof v === "string") return v;
  }
  return null;
}

export type PlatformStripeReadiness = {
  accountId: string | null;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  usBankDebitCapability: string | null;
  /** True when platform can collect US bank debits (ACH + Financial Connections path used by NXRENT). */
  renterAchReady: boolean;
};

export async function snapshotPlatformStripeReadiness(stripe: Stripe): Promise<PlatformStripeReadiness> {
  const platform = await stripe.accounts.retrieve();
  const us = pickUsBankDebitCapability(platform.capabilities);
  return {
    accountId: platform.id ?? null,
    chargesEnabled: Boolean(platform.charges_enabled),
    payoutsEnabled: Boolean(platform.payouts_enabled),
    usBankDebitCapability: us,
    renterAchReady: us === "active",
  };
}

export type ConnectedAccountReadiness = {
  accountId: string;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  transfersCapability: string | null;
  country: string | null;
};

export async function snapshotConnectedStripeReadiness(
  stripe: Stripe,
  connectedAccountId: string,
): Promise<ConnectedAccountReadiness> {
  const id = connectedAccountId.trim();
  const acct = await stripe.accounts.retrieve(id);
  return {
    accountId: id,
    chargesEnabled: Boolean(acct.charges_enabled),
    payoutsEnabled: Boolean(acct.payouts_enabled),
    transfersCapability: readCapabilityStatus(acct.capabilities, "transfers"),
    country: typeof acct.country === "string" ? acct.country.toUpperCase() : null,
  };
}
