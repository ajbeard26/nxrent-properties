export type LicenseRegistrySuggestion = {
  state: string;
  licenseNumber: string;
  holderName: string | null;
  licenseType: string | null;
  status: string | null;
  expiresAt: string | null;
  source: string;
  sourceRecordUrl: string | null;
};

export type LicenseRegistryLookupResult =
  | { status: "ok"; suggestion: LicenseRegistrySuggestion; matches?: undefined }
  | { status: "not_found"; suggestion?: undefined; matches?: undefined }
  | { status: "unsupported"; suggestion?: undefined; matches?: undefined }
  | { status: "ambiguous"; suggestion?: undefined; matches: LicenseRegistrySuggestion[] }
  | { status: "error"; suggestion?: undefined; matches?: undefined; message: string };

export type LicenseRegistryLookupInput = {
  state: string;
  licenseNumber: string;
  lastName?: string | null;
};

export const LICENSE_REGISTRY_SUPPORTED_STATES = ["NY", "CO", "TX"] as const;

export type LicenseRegistrySupportedState = (typeof LICENSE_REGISTRY_SUPPORTED_STATES)[number];

export function isLicenseRegistrySupportedState(state: string): state is LicenseRegistrySupportedState {
  return (LICENSE_REGISTRY_SUPPORTED_STATES as readonly string[]).includes(state.trim().toUpperCase());
}

/**
 * California publishes monthly licensee file downloads and a web search UI, but not a
 * Socrata-style live API comparable to NY/CO/TX — keep CA on manual board lookup.
 */
export function licenseRegistryUnsupportedMessage(state: string | null | undefined): string {
  const key = (state || "").trim().toUpperCase();
  if (key === "CA") {
    return "California does not offer a live open-data API for automatic license prefill. Use the BBC / DCA license search links below to verify, then enter details manually.";
  }
  if (key) {
    return `Live registry prefill is available for NY, CO, and TX. For ${key}, use the board lookup link to verify this license.`;
  }
  return "Live registry prefill is available for NY, CO, and TX. Use the board lookup link for this state.";
}

/** Map registry license type text into a short vault label. */
export function labelFromRegistryLicenseType(licenseType: string | null | undefined): string | null {
  const raw = (licenseType || "").trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (/manicur|nail/.test(lower)) return "Manicurist / nail technician license";
  if (/esthetic|aesthetic|wax/.test(lower)) return "Esthetician license";
  if (/eyelash/.test(lower)) return "Eyelash extension specialist license";
  if (/barber/.test(lower)) return "Barber license";
  if (/massage/.test(lower)) return "Massage therapy license";
  if (/hair\s*design|hairstylist/.test(lower)) return "Hair designer license";
  if (/cosmetolog|appearance enhancement/.test(lower)) return "Cosmetology license";
  if (/^cos$/i.test(raw) || /^coz$/i.test(raw)) return "Cosmetology license";
  if (/^bar$/i.test(raw)) return "Barber license";
  if (/^man$/i.test(raw)) return "Manicurist / nail technician license";
  if (/^est$/i.test(raw)) return "Esthetician license";
  return `${raw} license`.slice(0, 200);
}

export function normalizeLicenseNumber(value: string): string {
  return value.trim().replace(/\s+/g, "").toUpperCase();
}

/** Parse YYYY-MM-DD or ISO / MM/DD/YYYY into YYYY-MM-DD. */
export function normalizeRegistryExpiry(raw: string | null | undefined): string | null {
  const v = (raw || "").trim();
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  const mdy = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (mdy) {
    const mm = mdy[1].padStart(2, "0");
    const dd = mdy[2].padStart(2, "0");
    return `${mdy[3]}-${mm}-${dd}`;
  }
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}
