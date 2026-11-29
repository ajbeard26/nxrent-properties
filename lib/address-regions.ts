/**
 * US states + Canadian provinces/territories and postal validation for salon locations.
 */

export type WorkspaceCountry = "US" | "CA";

type RegionOption = { code: string; name: string };

const US_STATES: RegionOption[] = [
  { code: "AL", name: "Alabama" },
  { code: "AK", name: "Alaska" },
  { code: "AZ", name: "Arizona" },
  { code: "AR", name: "Arkansas" },
  { code: "CA", name: "California" },
  { code: "CO", name: "Colorado" },
  { code: "CT", name: "Connecticut" },
  { code: "DE", name: "Delaware" },
  { code: "DC", name: "District of Columbia" },
  { code: "FL", name: "Florida" },
  { code: "GA", name: "Georgia" },
  { code: "HI", name: "Hawaii" },
  { code: "ID", name: "Idaho" },
  { code: "IL", name: "Illinois" },
  { code: "IN", name: "Indiana" },
  { code: "IA", name: "Iowa" },
  { code: "KS", name: "Kansas" },
  { code: "KY", name: "Kentucky" },
  { code: "LA", name: "Louisiana" },
  { code: "ME", name: "Maine" },
  { code: "MD", name: "Maryland" },
  { code: "MA", name: "Massachusetts" },
  { code: "MI", name: "Michigan" },
  { code: "MN", name: "Minnesota" },
  { code: "MS", name: "Mississippi" },
  { code: "MO", name: "Missouri" },
  { code: "MT", name: "Montana" },
  { code: "NE", name: "Nebraska" },
  { code: "NV", name: "Nevada" },
  { code: "NH", name: "New Hampshire" },
  { code: "NJ", name: "New Jersey" },
  { code: "NM", name: "New Mexico" },
  { code: "NY", name: "New York" },
  { code: "NC", name: "North Carolina" },
  { code: "ND", name: "North Dakota" },
  { code: "OH", name: "Ohio" },
  { code: "OK", name: "Oklahoma" },
  { code: "OR", name: "Oregon" },
  { code: "PA", name: "Pennsylvania" },
  { code: "RI", name: "Rhode Island" },
  { code: "SC", name: "South Carolina" },
  { code: "SD", name: "South Dakota" },
  { code: "TN", name: "Tennessee" },
  { code: "TX", name: "Texas" },
  { code: "UT", name: "Utah" },
  { code: "VT", name: "Vermont" },
  { code: "VA", name: "Virginia" },
  { code: "WA", name: "Washington" },
  { code: "WV", name: "West Virginia" },
  { code: "WI", name: "Wisconsin" },
  { code: "WY", name: "Wyoming" },
];

const CA_PROVINCES: RegionOption[] = [
  { code: "AB", name: "Alberta" },
  { code: "BC", name: "British Columbia" },
  { code: "MB", name: "Manitoba" },
  { code: "NB", name: "New Brunswick" },
  { code: "NL", name: "Newfoundland and Labrador" },
  { code: "NS", name: "Nova Scotia" },
  { code: "NT", name: "Northwest Territories" },
  { code: "NU", name: "Nunavut" },
  { code: "ON", name: "Ontario" },
  { code: "PE", name: "Prince Edward Island" },
  { code: "QC", name: "Quebec" },
  { code: "SK", name: "Saskatchewan" },
  { code: "YT", name: "Yukon" },
];

const US_STATE_CODES = new Set(US_STATES.map((s) => s.code));
const CA_PROVINCE_CODES = new Set(CA_PROVINCES.map((p) => p.code));

export function regionsForCountry(country: WorkspaceCountry): RegionOption[] {
  return country === "CA" ? CA_PROVINCES : US_STATES;
}

export function regionLabel(country: WorkspaceCountry): string {
  return country === "CA" ? "Province or territory" : "State";
}

export function postalLabel(country: WorkspaceCountry): string {
  return country === "CA" ? "Postal code" : "ZIP code";
}

function normalizeRegionCode(raw: string | null | undefined): string {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 2);
}

/** Normalize Canadian postal to "A1A 1A1" or US ZIP to "12345" / "12345-6789". */
export function normalizePostalCode(
  country: WorkspaceCountry,
  raw: string | null | undefined,
): string | null {
  const value = String(raw || "").trim().toUpperCase();
  if (!value) return null;
  if (country === "CA") {
    const compact = value.replace(/[^A-Z0-9]/g, "");
    if (compact.length !== 6) return value.slice(0, 10);
    return `${compact.slice(0, 3)} ${compact.slice(3)}`;
  }
  const digits = value.replace(/[^\d-]/g, "");
  return digits.slice(0, 10) || null;
}

const CA_POSTAL_RE = /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ ]?\d[ABCEGHJ-NPRSTV-Z]\d$/i;
const US_ZIP_RE = /^\d{5}(-\d{4})?$/;

export function isValidPostalCode(country: WorkspaceCountry, raw: string | null | undefined): boolean {
  const value = String(raw || "").trim();
  if (!value) return true; // optional field
  if (country === "CA") return CA_POSTAL_RE.test(value.replace(/\s+/g, " ").toUpperCase());
  return US_ZIP_RE.test(value);
}

export function isValidRegionCode(country: WorkspaceCountry, raw: string | null | undefined): boolean {
  const code = normalizeRegionCode(raw);
  if (!code) return true; // optional
  return country === "CA" ? CA_PROVINCE_CODES.has(code) : US_STATE_CODES.has(code);
}

export function looksLikeCanadianPostal(raw: string | null | undefined): boolean {
  const value = String(raw || "").trim();
  if (!value) return false;
  return CA_POSTAL_RE.test(value.replace(/\s+/g, " ").toUpperCase());
}

export function looksLikeCanadianRegion(raw: string | null | undefined): boolean {
  const code = normalizeRegionCode(raw);
  if (!code) return false;
  // Prefer codes that are Canada-only or strongly Canadian when flagging ambiguity.
  const caOnly = ["AB", "BC", "MB", "NB", "NL", "NS", "NT", "NU", "ON", "PE", "QC", "SK", "YT"];
  return caOnly.includes(code);
}

type LocationAddressInput = {
  state?: string | null;
  zipCode?: string | null;
};

export function validateLocationAddressForCountry(
  country: WorkspaceCountry,
  input: LocationAddressInput,
): { ok: true; state: string | null; zipCode: string | null } | { ok: false; error: string } {
  const stateRaw = String(input.state || "").trim();
  const zipRaw = String(input.zipCode || "").trim();
  if (stateRaw && !isValidRegionCode(country, stateRaw)) {
    return {
      ok: false,
      error:
        country === "CA"
          ? "Enter a valid Canadian province or territory code (e.g. ON, BC)."
          : "Enter a valid US state code (e.g. NY, TX).",
    };
  }
  if (zipRaw && !isValidPostalCode(country, zipRaw)) {
    return {
      ok: false,
      error:
        country === "CA"
          ? "Enter a valid Canadian postal code (e.g. M5V 2T6)."
          : "Enter a valid ZIP code (e.g. 10001 or 10001-1234).",
    };
  }
  return {
    ok: true,
    state: stateRaw ? normalizeRegionCode(stateRaw) : null,
    zipCode: normalizePostalCode(country, zipRaw),
  };
}
