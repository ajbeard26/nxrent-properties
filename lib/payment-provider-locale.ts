/**
 * Ensure Stripe/Square merchant country matches salon workspace country
 * before treating payments as ready.
 */

import type Stripe from "stripe";
import {
  bankDebitAllowedForCountry,
  normalizeWorkspaceCountry,
  type WorkspaceCurrency,
} from "@/lib/workspace-locale";
import type { WorkspaceCountry } from "@/lib/address-regions";

export function providerCountryMatchesSalon(
  salonCountry: WorkspaceCountry | string | null | undefined,
  providerCountry: string | null | undefined,
): boolean {
  const salon = normalizeWorkspaceCountry(salonCountry) ?? "US";
  const provider = String(providerCountry || "")
    .trim()
    .toUpperCase();
  if (!provider) return false;
  if (salon === "CA") return provider === "CA" || provider === "CAN";
  return provider === "US" || provider === "USA";
}

export function paymentProviderCountryMismatchMessage(salonCountry: WorkspaceCountry): string {
  return salonCountry === "CA"
    ? "Connect a Canadian Stripe or Square account that matches this workspace (CAD). The linked account country does not match Canada."
    : "Connect a United States Stripe or Square account that matches this workspace (USD). The linked account country does not match the United States.";
}

/** ACH is US-only; reject pay attempts for Canadian salons. */
export function assertBankDebitAllowedForSalon(country: WorkspaceCountry | string | null | undefined): string | null {
  if (bankDebitAllowedForCountry(country)) return null;
  return "Bank (ACH) payments are only available for United States salons. Pay by card instead.";
}

export async function stripeAccountCountry(
  stripe: Stripe,
  accountId?: string | null,
): Promise<string | null> {
  try {
    const acct = accountId?.trim()
      ? await stripe.accounts.retrieve(accountId.trim())
      : await stripe.accounts.retrieve();
    return typeof acct.country === "string" ? acct.country.toUpperCase() : null;
  } catch {
    return null;
  }
}

export async function stripeSecretKeyAccountCountry(secretKey: string): Promise<string | null> {
  const key = secretKey.trim();
  if (!key) return null;
  try {
    const Stripe = (await import("stripe")).default;
    const stripe = new Stripe(key);
    return stripeAccountCountry(stripe);
  } catch {
    return null;
  }
}

type SquareLocationCountryResult = {
  locationId: string | null;
  country: string | null;
  currency: WorkspaceCurrency | null;
};

export async function fetchSquareLocationCountry(opts: {
  accessToken: string;
  locationId?: string | null;
  baseUrl: string;
}): Promise<SquareLocationCountryResult> {
  try {
    const res = await fetch(`${opts.baseUrl}/v2/locations`, {
      headers: {
        Authorization: `Bearer ${opts.accessToken}`,
        "Square-Version": "2024-01-18",
      },
    });
    if (!res.ok) return { locationId: null, country: null, currency: null };
    const data = (await res.json()) as {
      locations?: {
        id: string;
        status?: string;
        country?: string;
        currency?: string;
      }[];
    };
    const active = (data.locations ?? []).filter((l) => !l.status || l.status === "ACTIVE");
    const preferred =
      (opts.locationId
        ? active.find((l) => l.id === opts.locationId) || active[0]
        : active[0]) ?? null;
    if (!preferred) return { locationId: null, country: null, currency: null };
    const currencyRaw = String(preferred.currency || "").toUpperCase();
    const currency: WorkspaceCurrency | null =
      currencyRaw === "CAD" ? "CAD" : currencyRaw === "USD" ? "USD" : null;
    return {
      locationId: preferred.id,
      country: preferred.country ? preferred.country.toUpperCase() : null,
      currency,
    };
  } catch {
    return { locationId: null, country: null, currency: null };
  }
}
