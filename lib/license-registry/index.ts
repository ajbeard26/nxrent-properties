import { lookupCoLicense } from "@/lib/license-registry/adapters/co";
import { lookupNyLicense } from "@/lib/license-registry/adapters/ny";
import { lookupTxLicense } from "@/lib/license-registry/adapters/tx";
import { sanitizeRegistrySuggestion } from "@/lib/license-registry/sanitize";
import {
  isLicenseRegistrySupportedState,
  normalizeLicenseNumber,
  type LicenseRegistryLookupInput,
  type LicenseRegistryLookupResult,
  type LicenseRegistrySuggestion,
} from "@/lib/license-registry/types";

export { isLicenseRegistrySupportedState } from "@/lib/license-registry/types";
export type { LicenseRegistryLookupInput, LicenseRegistryLookupResult } from "@/lib/license-registry/types";

function pickBestMatch(
  matches: LicenseRegistrySuggestion[],
  lastName?: string | null,
): LicenseRegistryLookupResult {
  const sanitized = matches.map(sanitizeRegistrySuggestion);
  if (sanitized.length === 0) return { status: "not_found" };
  if (sanitized.length === 1) return { status: "ok", suggestion: sanitized[0] };

  const last = (lastName || "").trim().toLowerCase();
  if (last) {
    const narrowed = sanitized.filter((m) => (m.holderName || "").toLowerCase().includes(last));
    if (narrowed.length === 1) return { status: "ok", suggestion: narrowed[0] };
    if (narrowed.length > 1) return { status: "ambiguous", matches: narrowed.slice(0, 3) };
  }

  const active = sanitized.filter((m) => /active|current|licensed/i.test(m.status || ""));
  if (active.length === 1) return { status: "ok", suggestion: active[0] };

  return { status: "ambiguous", matches: sanitized.slice(0, 3) };
}

export async function lookupLicenseRegistry(
  input: LicenseRegistryLookupInput,
): Promise<LicenseRegistryLookupResult> {
  const state = (input.state || "").trim().toUpperCase();
  const licenseNumber = normalizeLicenseNumber(input.licenseNumber || "");
  if (!licenseNumber || licenseNumber.length < 3) {
    return { status: "error", message: "Enter a valid license number." };
  }
  if (!isLicenseRegistrySupportedState(state)) {
    return { status: "unsupported" };
  }

  try {
    const opts = { licenseNumber, lastName: input.lastName };
    let matches: LicenseRegistrySuggestion[] = [];
    if (state === "NY") matches = await lookupNyLicense(opts);
    else if (state === "CO") matches = await lookupCoLicense(opts);
    else if (state === "TX") matches = await lookupTxLicense(opts);
    return pickBestMatch(matches, input.lastName);
  } catch (error) {
    return {
      status: "error",
      message: error instanceof Error ? error.message : "License registry lookup failed.",
    };
  }
}
