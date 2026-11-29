import { fetchSocrataJson, soqlLicenseEquals, soqlQuote } from "@/lib/license-registry/socrata";
import {
  normalizeLicenseNumber,
  normalizeRegistryExpiry,
  type LicenseRegistrySuggestion,
} from "@/lib/license-registry/types";

type TxRow = {
  license_type?: string;
  license_number?: string;
  business_name?: string;
  owner_name?: string;
  license_expiration_date_mmddccyy?: string;
};

const TX_ENDPOINT = "https://data.texas.gov/resource/7358-krk7.json";

const TX_BEAUTY_TYPE_PATTERN =
  "(upper(license_type) like '%COSMETOLOGY%' OR upper(license_type) like '%BARBER%' OR upper(license_type) like '%MANICUR%' OR upper(license_type) like '%ESTHETIC%' OR upper(license_type) like '%EYELASH%' OR upper(license_type) like '%HAIR%WEAV%' OR upper(license_type) like '%WIG%')";

function txHolderName(row: TxRow): string | null {
  return (row.owner_name || row.business_name || "").trim() || null;
}

export async function lookupTxLicense(opts: {
  licenseNumber: string;
  lastName?: string | null;
}): Promise<LicenseRegistrySuggestion[]> {
  const licenseClause = soqlLicenseEquals("license_number", opts.licenseNumber);
  const last = (opts.lastName || "").trim();
  const lastClause = last
    ? ` AND (upper(owner_name) like ${soqlQuote(`%${last.toUpperCase()}%`)} OR upper(business_name) like ${soqlQuote(`%${last.toUpperCase()}%`)})`
    : "";
  const where = `${licenseClause} AND ${TX_BEAUTY_TYPE_PATTERN}${lastClause}`;

  const rows = await fetchSocrataJson<TxRow>(TX_ENDPOINT, {
    $where: where,
    $limit: "5",
  });

  return rows.map((row) => {
    const licenseNumber = normalizeLicenseNumber(row.license_number || opts.licenseNumber);
    return {
      state: "TX",
      licenseNumber,
      holderName: txHolderName(row),
      licenseType: (row.license_type || "").trim() || null,
      status: null,
      expiresAt: normalizeRegistryExpiry(row.license_expiration_date_mmddccyy),
      source: "Texas Open Data · TDLR All Licenses",
      sourceRecordUrl: "https://www.tdlr.texas.gov/LicenseSearch/",
    };
  });
}
