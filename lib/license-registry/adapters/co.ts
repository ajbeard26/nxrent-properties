import { sanitizeRegistrySourceUrl } from "@/lib/license-registry/sanitize";
import { fetchSocrataJson, soqlLicenseEquals, soqlQuote } from "@/lib/license-registry/socrata";
import {
  normalizeLicenseNumber,
  normalizeRegistryExpiry,
  type LicenseRegistrySuggestion,
} from "@/lib/license-registry/types";

type CoRow = {
  lastname?: string;
  firstname?: string;
  middlename?: string;
  licensetype?: string;
  licensenumber?: string;
  licenseexpirationdate?: string;
  licensestatusdescription?: string;
  linktoverifylicense?: { url?: string } | string;
};

/** Beauty / appearance prefixes in Colorado DORA open data. */
const CO_BEAUTY_TYPES = ["COS", "COZ", "BAR", "MAN", "EST", "HWE", "EE"] as const;

const CO_ENDPOINT = "https://data.colorado.gov/resource/7s5z-vewr.json";

function coVerifyUrl(row: CoRow): string | null {
  const link = row.linktoverifylicense;
  if (!link) return null;
  const raw = typeof link === "string" ? link.trim() : (link.url || "").trim();
  return sanitizeRegistrySourceUrl(raw || null);
}

function coHolderName(row: CoRow): string | null {
  const parts = [row.firstname, row.middlename, row.lastname]
    .map((p) => (p || "").trim())
    .filter(Boolean);
  return parts.length ? parts.join(" ") : null;
}

export async function lookupCoLicense(opts: {
  licenseNumber: string;
  lastName?: string | null;
}): Promise<LicenseRegistrySuggestion[]> {
  const typeList = CO_BEAUTY_TYPES.map((t) => soqlQuote(t)).join(", ");
  const licenseClause = soqlLicenseEquals("licensenumber", opts.licenseNumber);
  const last = (opts.lastName || "").trim();
  const lastClause = last ? ` AND upper(lastname) like ${soqlQuote(`${last.toUpperCase()}%`)}` : "";
  const where = `${licenseClause} AND licensetype in (${typeList})${lastClause}`;

  const rows = await fetchSocrataJson<CoRow>(CO_ENDPOINT, {
    $where: where,
    $limit: "5",
  });

  return rows.map((row) => {
    const licenseNumber = normalizeLicenseNumber(row.licensenumber || opts.licenseNumber);
    return {
      state: "CO",
      licenseNumber,
      holderName: coHolderName(row),
      licenseType: (row.licensetype || "").trim() || null,
      status: (row.licensestatusdescription || "").trim() || null,
      expiresAt: normalizeRegistryExpiry(row.licenseexpirationdate),
      source: "Colorado Information Marketplace · Professional Licenses",
      sourceRecordUrl: coVerifyUrl(row) || "https://data.colorado.gov/d/7s5z-vewr",
    };
  });
}
