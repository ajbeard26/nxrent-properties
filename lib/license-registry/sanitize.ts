import { normalizeHttpsUrl } from "@/lib/https-url";
import type { LicenseRegistrySuggestion } from "@/lib/license-registry/types";

export function sanitizeRegistrySourceUrl(raw: string | null | undefined): string | null {
  return normalizeHttpsUrl(raw, 2048);
}

export function sanitizeRegistrySuggestion(suggestion: LicenseRegistrySuggestion): LicenseRegistrySuggestion {
  return {
    ...suggestion,
    sourceRecordUrl: sanitizeRegistrySourceUrl(suggestion.sourceRecordUrl),
  };
}
