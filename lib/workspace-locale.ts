/**
 * Salon-owned market locale: country, renter currency, IANA time zone.
 * NXRENT platform subscription billing remains USD regardless of salon currency.
 */

import type { WorkspaceCountry } from "@/lib/address-regions";

export type WorkspaceCurrency = "USD" | "CAD";

type TimeZoneOption = { value: string; label: string };

export const US_TIMEZONES: TimeZoneOption[] = [
  { value: "America/New_York", label: "Eastern (New York)" },
  { value: "America/Chicago", label: "Central (Chicago)" },
  { value: "America/Denver", label: "Mountain (Denver)" },
  { value: "America/Phoenix", label: "Arizona (Phoenix)" },
  { value: "America/Los_Angeles", label: "Pacific (Los Angeles)" },
  { value: "America/Anchorage", label: "Alaska (Anchorage)" },
  { value: "Pacific/Honolulu", label: "Hawaii (Honolulu)" },
];

export const CA_TIMEZONES: TimeZoneOption[] = [
  { value: "America/St_Johns", label: "Newfoundland (St. John's)" },
  { value: "America/Halifax", label: "Atlantic (Halifax)" },
  { value: "America/Toronto", label: "Eastern (Toronto)" },
  { value: "America/Winnipeg", label: "Central (Winnipeg)" },
  { value: "America/Regina", label: "Saskatchewan (Regina)" },
  { value: "America/Edmonton", label: "Mountain (Edmonton)" },
  { value: "America/Vancouver", label: "Pacific (Vancouver)" },
  { value: "America/Whitehorse", label: "Yukon (Whitehorse)" },
];

const ALL_TZ = new Set([...US_TIMEZONES, ...CA_TIMEZONES].map((t) => t.value));

export function normalizeWorkspaceCountry(raw: unknown): WorkspaceCountry | null {
  const value = String(raw || "")
    .trim()
    .toUpperCase();
  if (value === "US" || value === "USA" || value === "UNITED STATES") return "US";
  if (value === "CA" || value === "CAN" || value === "CANADA") return "CA";
  return null;
}

export function normalizeWorkspaceCurrency(raw: unknown): WorkspaceCurrency | null {
  const value = String(raw || "")
    .trim()
    .toUpperCase();
  if (value === "USD" || value === "US$") return "USD";
  if (value === "CAD" || value === "CA$" || value === "CDN") return "CAD";
  return null;
}

export function defaultCurrencyForCountry(country: WorkspaceCountry): WorkspaceCurrency {
  return country === "CA" ? "CAD" : "USD";
}

export function defaultTimeZoneForCountry(country: WorkspaceCountry): string {
  return country === "CA" ? "America/Toronto" : "America/New_York";
}

function timeZonesForCountry(country: WorkspaceCountry): TimeZoneOption[] {
  return country === "CA" ? CA_TIMEZONES : US_TIMEZONES;
}

export function isAllowedTimeZone(country: WorkspaceCountry, timeZone: string): boolean {
  const tz = String(timeZone || "").trim();
  if (!tz) return false;
  return timeZonesForCountry(country).some((t) => t.value === tz) || ALL_TZ.has(tz);
}

export function resolveSignupLocale(input: {
  country?: unknown;
  currency?: unknown;
  timeZone?: unknown;
}): {
  ok: true;
  country: WorkspaceCountry;
  currency: WorkspaceCurrency;
  timeZone: string;
} | { ok: false; error: string } {
  const country = normalizeWorkspaceCountry(input.country) ?? "US";
  const currencyRaw = normalizeWorkspaceCurrency(input.currency);
  const currency = currencyRaw ?? defaultCurrencyForCountry(country);
  if (currency !== defaultCurrencyForCountry(country)) {
    return {
      ok: false,
      error:
        country === "CA"
          ? "Canadian salons use CAD for renter rent and invoices."
          : "United States salons use USD for renter rent and invoices.",
    };
  }
  let timeZone = String(input.timeZone || "").trim();
  if (!timeZone) timeZone = defaultTimeZoneForCountry(country);
  if (!isAllowedTimeZone(country, timeZone)) {
    return { ok: false, error: "Choose a valid time zone for your country." };
  }
  return { ok: true, country, currency, timeZone };
}

/** Stripe/Square API currency codes (lowercase). */
export function paymentCurrencyCode(currency: WorkspaceCurrency | string | null | undefined): "usd" | "cad" {
  return normalizeWorkspaceCurrency(currency) === "CAD" ? "cad" : "usd";
}

export function squarePaymentCurrency(currency: WorkspaceCurrency | string | null | undefined): "USD" | "CAD" {
  return normalizeWorkspaceCurrency(currency) === "CAD" ? "CAD" : "USD";
}

/** ACH / US bank debit is not offered for Canadian salons. */
export function bankDebitAllowedForCountry(country: WorkspaceCountry | string | null | undefined): boolean {
  return normalizeWorkspaceCountry(country) !== "CA";
}

export type SalonFinancialActivity = {
  invoiceCount: number;
  paymentCount: number;
  depositLedgerCount: number;
  nxrentPlanPaymentCount: number;
};

export function salonHasFinancialActivity(counts: SalonFinancialActivity): boolean {
  return (
    counts.invoiceCount > 0 ||
    counts.paymentCount > 0 ||
    counts.depositLedgerCount > 0 ||
    counts.nxrentPlanPaymentCount > 0
  );
}

export const COUNTRY_CURRENCY_LOCKED_MESSAGE =
  "Country and currency cannot be changed after invoices or payments exist. Contact NXRENT support for assistance.";

/**
 * Format a major-unit amount (dollars) in the salon currency.
 * Prefer this over hardcoded USD formatters for renter-facing money.
 */
export function formatSalonMoney(
  amount: number,
  currency: WorkspaceCurrency | string | null | undefined,
  opts?: { compact?: boolean },
): string {
  const cur = normalizeWorkspaceCurrency(currency) ?? "USD";
  const n = Number.isFinite(amount) ? amount : 0;
  const locale = cur === "CAD" ? "en-CA" : "en-US";
  if (opts?.compact && Number.isInteger(n)) {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: cur,
      currencyDisplay: "symbol",
      maximumFractionDigits: 0,
    }).format(n);
  }
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: cur,
    currencyDisplay: "symbol",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

/** Dollars (Float) → integer minor units for Stripe/Square. */
export function dollarsToMinorUnits(amount: number): number {
  return Math.round((Number.isFinite(amount) ? amount : 0) * 100);
}
