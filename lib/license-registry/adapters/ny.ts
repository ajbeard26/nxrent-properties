import { fetchSocrataJson, soqlLicenseEquals, soqlQuote } from "@/lib/license-registry/socrata";
import {
  normalizeLicenseNumber,
  normalizeRegistryExpiry,
  type LicenseRegistrySuggestion,
} from "@/lib/license-registry/types";

type NyRow = {
  license_number?: string;
  license_type?: string;
  license_holder_name?: string;
  license_expiration_date?: string;
};

const NY_ENDPOINT = "https://data.ny.gov/resource/ucu3-8265.json";

export async function lookupNyLicense(opts: {
  licenseNumber: string;
  lastName?: string | null;
}): Promise<LicenseRegistrySuggestion[]> {
  const licenseClause = soqlLicenseEquals("license_number", opts.licenseNumber);
  const last = (opts.lastName || "").trim();
  const where = last
    ? `${licenseClause} AND upper(license_holder_name) like ${soqlQuote(`%${last.toUpperCase()}%`)}`
    : licenseClause;

  const rows = await fetchSocrataJson<NyRow>(NY_ENDPOINT, {
    $where: where,
    $limit: "5",
  });

  return rows.map((row) => {
    const licenseNumber = normalizeLicenseNumber(row.license_number || opts.licenseNumber);
    return {
      state: "NY",
      licenseNumber,
      holderName: (row.license_holder_name || "").trim() || null,
      licenseType: (row.license_type || "").trim() || null,
      status: "Active",
      expiresAt: normalizeRegistryExpiry(row.license_expiration_date),
      source: "NY Open Data · Active Appearance Enhancement and Barber Licenses",
      sourceRecordUrl: "https://data.ny.gov/d/ucu3-8265",
    };
  });
}
