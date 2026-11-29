/**
 * Curated US state licensing board + lookup defaults for salon/beauty workspaces.
 * Owners can override per-state in Settings → Automations. Links are public board pages.
 */

export type JurisdictionDefault = {
  state: string;
  label: string;
  boardUrl: string;
  licenseLookupUrl: string;
};

const DEFAULTS: Record<string, Omit<JurisdictionDefault, "state">> = {
  CA: {
    label: "California Board of Barbering and Cosmetology",
    /** Official BBC home — preferred board landing for compliance links. */
    boardUrl: "https://www.barbercosmo.ca.gov/",
    /** DCA BreEZe / license search (live individual verification). */
    licenseLookupUrl: "https://search.dca.ca.gov/",
  },
  TX: {
    label: "Texas Department of Licensing and Regulation",
    boardUrl: "https://www.tdlr.texas.gov/",
    licenseLookupUrl: "https://www.tdlr.texas.gov/LicenseSearch/",
  },
  FL: {
    label: "Florida DBPR — Cosmetology",
    boardUrl: "https://www.myfloridalicense.com/intentions2.asp",
    licenseLookupUrl: "https://www.myfloridalicense.com/wl11.asp?mode=0&SID=",
  },
  NY: {
    label: "New York DOS — Appearance Enhancement",
    boardUrl: "https://dos.ny.gov/appearance-enhancement",
    licenseLookupUrl: "https://appext20.dos.ny.gov/lcopublic/main_startPage.do",
  },
  IL: {
    label: "Illinois IDFPR — Cosmetology",
    boardUrl: "https://idfpr.illinois.gov/profs/cosmo.html",
    licenseLookupUrl: "https://online-dfpr.micropact.com/lookup/licenselookup.aspx",
  },
  GA: {
    label: "Georgia Secretary of State — Cosmetology",
    boardUrl: "https://sos.ga.gov/board-cosmetology-and-barbers",
    licenseLookupUrl: "https://sos.ga.gov/licensing-verification",
  },
  NC: {
    label: "North Carolina Board of Cosmetic Art Examiners",
    boardUrl: "https://www.nccosmeticarts.com/",
    licenseLookupUrl: "https://www.nccosmeticarts.com/licensee-lookup/",
  },
  OH: {
    label: "Ohio State Cosmetology and Barber Board",
    boardUrl: "https://cos.ohio.gov/",
    licenseLookupUrl: "https://elicense.ohio.gov/oh_verifylicense",
  },
  PA: {
    label: "Pennsylvania State Board of Cosmetology",
    boardUrl: "https://www.dos.pa.gov/ProfessionalLicensing/BoardsCommissions/Cosmetology/",
    licenseLookupUrl: "https://www.pals.pa.gov/#/page/search",
  },
  AZ: {
    label: "Arizona Board of Cosmetology",
    boardUrl: "https://boc.az.gov/",
    licenseLookupUrl: "https://azboc.igovsolution.net/online/Lookups/Individual_Lookup.aspx",
  },
  CO: {
    label: "Colorado Office of Barber and Cosmetology Licensure",
    boardUrl: "https://dpo.colorado.gov/BarberCosmetology",
    licenseLookupUrl: "https://apps.colorado.gov/dora/licensing/Lookup/LicenseLookup.aspx",
  },
  WA: {
    label: "Washington DOL — Cosmetology",
    boardUrl: "https://www.dol.wa.gov/business/cosmetology/",
    licenseLookupUrl: "https://fortress.wa.gov/dol/dolprod/bpdLicenseQuery/",
  },
};

export function jurisdictionDefaultForState(state: string | null | undefined): JurisdictionDefault | null {
  const key = (state || "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(key)) return null;
  const row = DEFAULTS[key];
  if (!row) return null;
  return { state: key, ...row };
}

export function mergeJurisdictionDefaults(input: {
  state: string;
  label?: string | null;
  boardUrl?: string | null;
  licenseLookupUrl?: string | null;
  customized?: boolean;
}): { label: string; boardUrl: string | null; licenseLookupUrl: string | null; hasSuggestedDefaults: boolean } {
  const suggested = jurisdictionDefaultForState(input.state);
  const hasSuggestedDefaults = Boolean(suggested);
  if (input.customized) {
    return {
      label: (input.label || "").trim() || suggested?.label || `${input.state} licensing board`,
      boardUrl: input.boardUrl ?? null,
      licenseLookupUrl: input.licenseLookupUrl ?? null,
      hasSuggestedDefaults,
    };
  }
  return {
    label: (input.label || "").trim() || suggested?.label || `${input.state} licensing board`,
    boardUrl: input.boardUrl || suggested?.boardUrl || null,
    licenseLookupUrl: input.licenseLookupUrl || suggested?.licenseLookupUrl || null,
    hasSuggestedDefaults,
  };
}
