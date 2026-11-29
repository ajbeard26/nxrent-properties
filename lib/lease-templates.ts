import {
  buildGoverningLawLine,
  normalizeAgreementTerminology,
  type AgreementTerminology,
} from "./agreement-terminology";

export const LEASE_TEMPLATE_KEYS = [
  "OWNER_CUSTOM",
  "BOOTH_RENTAL_STANDARD",
  "CHAIR_RENTAL_SIMPLE",
  "SUITE_LICENSE_MONTHLY",
  "BOOTH_SHORT_TERM",
  "ONTARIO_BOOTH",
  "BC_BOOTH",
  "TEXAS_BOOTH",
  "FLORIDA_BOOTH",
] as const;

export type LeaseTemplateKey = (typeof LEASE_TEMPLATE_KEYS)[number];

export const LEASE_TEMPLATE_META: Record<
  LeaseTemplateKey,
  { title: string; description: string; group?: "standard" | "region" }
> = {
  OWNER_CUSTOM: {
    title: "Custom — full agreement",
    description: "Write your complete lease. Use merge tags for renter, suite, rent, and dates.",
    group: "standard",
  },
  BOOTH_RENTAL_STANDARD: {
    title: "Standard booth rental",
    description: "Monthly booth rent, suite rules, and termination notice.",
    group: "standard",
  },
  CHAIR_RENTAL_SIMPLE: {
    title: "Chair rental (simple)",
    description: "Straightforward chair/suite fee and salon conduct terms.",
    group: "standard",
  },
  SUITE_LICENSE_MONTHLY: {
    title: "Suite license (monthly)",
    description: "License to use designated suite space; utilities and access.",
    group: "standard",
  },
  BOOTH_SHORT_TERM: {
    title: "Short-term booth",
    description: "Fixed term, proration note, and renewal option language.",
    group: "standard",
  },
  ONTARIO_BOOTH: {
    title: "Ontario booth pack",
    description: "Booth / station agreement framed for Ontario salons (independent contractor).",
    group: "region",
  },
  BC_BOOTH: {
    title: "British Columbia booth pack",
    description: "Booth / station agreement framed for BC salons (independent contractor).",
    group: "region",
  },
  TEXAS_BOOTH: {
    title: "Texas booth pack",
    description: "Booth rental pack for Texas salons with TDLR-aware conduct language.",
    group: "region",
  },
  FLORIDA_BOOTH: {
    title: "Florida booth pack",
    description: "Booth rental pack for Florida salons with DBPR-aware conduct language.",
    group: "region",
  },
};

export const LEASE_TEMPLATE_SELECT_GROUPS: {
  label: string;
  keys: LeaseTemplateKey[];
}[] = [
  {
    label: "Standard",
    keys: ["BOOTH_RENTAL_STANDARD", "CHAIR_RENTAL_SIMPLE", "SUITE_LICENSE_MONTHLY", "BOOTH_SHORT_TERM"],
  },
  {
    label: "Province / state packs",
    keys: ["ONTARIO_BOOTH", "BC_BOOTH", "TEXAS_BOOTH", "FLORIDA_BOOTH"],
  },
  {
    label: "Custom",
    keys: ["OWNER_CUSTOM"],
  },
];

/** Single-line address from primary location (street, city, state, ZIP, phone). */

type LeasePlaceholders = {
  tenantName: string;
  tenantEmail: string;
  suiteName: string;
  locationName: string;
  locationAddress: string;
  landlordName: string;
  landlordPartyLine: string;
  coOwnerName: string;
  coOwnerJoin: string;
  salonName: string;
  monthlyRent: string;
  billingCadenceLabel: string;
  leaseEndDate: string;
  chargeDaysLabel: string;
  workScheduleNote: string;
  additionalTerms: string;
  governingLaw: string;
};

function templateBody(key: LeaseTemplateKey, terminology: AgreementTerminology): string {
  switch (key) {
    case "OWNER_CUSTOM":
      throw new Error("OWNER_CUSTOM uses leaseCustomBody");
    case "BOOTH_RENTAL_STANDARD":
      if (terminology === "LICENSE") {
        return `BOOTH LICENSE AGREEMENT

This Booth License Agreement ("Agreement") is entered into as of {{leaseSignDate}} between {{landlordPartyLine}} ("Licensor"), operating {{salonName}}, and {{tenantName}} ("Licensee").

1. PREMISES. Licensee is granted a non-exclusive license to use the booth/suite designated as {{suiteName}} at {{locationName}} for the operation of Licensee's independent business.

2. LICENSE FEE. Licensee shall pay {{monthlyRent}} per {{billingCadenceLabel}}, due according to the charge schedule: {{chargeDaysLabel}}. {{workScheduleNote}}

3. TERM. This Agreement continues until {{leaseEndDate}}, unless terminated as provided herein.

4. UTILITIES & COMMON AREAS. Licensee may use shared salon utilities and common areas consistent with posted salon rules.

5. INDEPENDENT CONTRACTOR. Licensee is an independent contractor, not an employee of the Licensor.

6. TERMINATION. Either party may terminate with written notice as permitted by local law and any addendum the parties sign.

7. GOVERNING LAW. {{governingLaw}}

8. ADDITIONAL TERMS.
{{additionalTerms}}

By acknowledging electronically, Licensee agrees to the terms above.`;
      }
      return `BOOTH RENTAL AGREEMENT

This Booth Rental Agreement ("Agreement") is entered into as of {{leaseSignDate}} between {{landlordPartyLine}} ("Salon Owner"), operating {{salonName}}, and {{tenantName}} ("Renter").

1. PREMISES. Renter is granted use of the booth/suite designated as {{suiteName}} at {{locationName}} for the operation of Renter's independent business.

2. RENT. Renter shall pay {{monthlyRent}} per {{billingCadenceLabel}}, due according to the charge schedule: {{chargeDaysLabel}}. {{workScheduleNote}}

3. TERM. This Agreement continues until {{leaseEndDate}}, unless terminated as provided herein.

4. UTILITIES & COMMON AREAS. Renter may use shared salon utilities and common areas consistent with posted salon rules.

5. INDEPENDENT CONTRACTOR. Renter is an independent contractor, not an employee of the Salon Owner.

6. TERMINATION. Either party may terminate with written notice as permitted by local law and any addendum the parties sign.

7. GOVERNING LAW. {{governingLaw}}

8. ADDITIONAL TERMS.
{{additionalTerms}}

By acknowledging electronically, Renter agrees to the terms above.`;

    case "CHAIR_RENTAL_SIMPLE":
      if (terminology === "LICENSE") {
        return `CHAIR LICENSE AGREEMENT

Between {{landlordPartyLine}} ("Licensor") and {{tenantName}} ("Licensee") for {{salonName}}, suite/chair {{suiteName}}, {{locationName}}.

License fee: {{monthlyRent}} ({{billingCadenceLabel}}). Payment due: {{chargeDaysLabel}}.

Hours / schedule note: {{workScheduleNote}}

Licensee maintains own bookings, supplies, and insurance where required. Licensor provides station access per salon policies.

Agreement end target date: {{leaseEndDate}}.

GOVERNING LAW. {{governingLaw}}

{{additionalTerms}}

Acknowledged by Licensee: {{tenantName}} ({{tenantEmail}})`;
      }
      return `CHAIR RENTAL AGREEMENT

Between {{landlordPartyLine}} ("Owner") and {{tenantName}} ("Stylist") for {{salonName}}, suite/chair {{suiteName}}, {{locationName}}.

Rent: {{monthlyRent}} ({{billingCadenceLabel}}). Payment due: {{chargeDaysLabel}}.

Hours / schedule note: {{workScheduleNote}}

Stylist maintains own bookings, supplies, and insurance where required. Owner provides station access per salon policies.

Lease end target date: {{leaseEndDate}}.

GOVERNING LAW. {{governingLaw}}

{{additionalTerms}}

Acknowledged by Stylist: {{tenantName}} ({{tenantEmail}})`;

    case "SUITE_LICENSE_MONTHLY":
      if (terminology === "LEASE") {
        return `SUITE RENTAL AGREEMENT

Landlord: {{landlordPartyLine}}, {{salonName}}
Tenant: {{tenantName}}
Premises: {{suiteName}} at {{locationName}}

Rent: {{monthlyRent}} per {{billingCadenceLabel}}, payable {{chargeDaysLabel}}.

Tenant will use the suite only for lawful personal services business and will comply with building and salon rules.

Term through {{leaseEndDate}}, unless extended in writing.

Billing / operations note: {{workScheduleNote}}

GOVERNING LAW. {{governingLaw}}

{{additionalTerms}}`;
      }
      return `SUITE LICENSE AGREEMENT

Licensor: {{landlordPartyLine}}, {{salonName}}
Licensee: {{tenantName}}
Premises: {{suiteName}} at {{locationName}}

License fee: {{monthlyRent}} per {{billingCadenceLabel}}, payable {{chargeDaysLabel}}.

Licensee will use the suite only for lawful personal services business and will comply with building and salon rules.

Term through {{leaseEndDate}}, unless extended in writing.

Billing / operations note: {{workScheduleNote}}

GOVERNING LAW. {{governingLaw}}

{{additionalTerms}}`;

    case "BOOTH_SHORT_TERM":
      if (terminology === "LICENSE") {
        return `SHORT-TERM BOOTH LICENSE

Parties: {{landlordPartyLine}} ("Licensor") and {{tenantName}} ("Licensee"), {{salonName}}.

Location: {{suiteName}}, {{locationName}}.

License fee: {{monthlyRent}} per {{billingCadenceLabel}} with charges on {{chargeDaysLabel}}.

This short-term arrangement is intended through {{leaseEndDate}} and may convert to month-to-month only if both parties agree in writing.

Schedule: {{workScheduleNote}}

GOVERNING LAW. {{governingLaw}}

{{additionalTerms}}`;
      }
      return `SHORT-TERM BOOTH AGREEMENT

Parties: {{landlordPartyLine}} ("Operator") and {{tenantName}} ("Renter"), {{salonName}}.

Location: {{suiteName}}, {{locationName}}.

Fixed rent: {{monthlyRent}} per {{billingCadenceLabel}} with charges on {{chargeDaysLabel}}.

This short-term arrangement is intended through {{leaseEndDate}} and may convert to month-to-month only if both parties agree in writing.

Schedule: {{workScheduleNote}}

GOVERNING LAW. {{governingLaw}}

{{additionalTerms}}`;

    case "ONTARIO_BOOTH":
      return `ONTARIO BOOTH / STATION AGREEMENT

This Agreement is entered into as of {{leaseSignDate}} between {{landlordPartyLine}} ("Salon"), operating {{salonName}} at {{locationAddress}}, and {{tenantName}} ("Licensee").

1. PREMISES. Salon grants Licensee a non-exclusive right to use booth/station {{suiteName}} at {{locationName}} for Licensee's independent personal-services business.

2. FEE. Licensee shall pay {{monthlyRent}} per {{billingCadenceLabel}}, due {{chargeDaysLabel}}. {{workScheduleNote}}

3. TERM. Continues until {{leaseEndDate}}, unless ended earlier as permitted by this Agreement and applicable Ontario law.

4. INDEPENDENT CONTRACTOR. Licensee is an independent contractor, not an employee of Salon. Licensee is responsible for their own clients, tools, insurance, and taxes, including GST/HST where applicable.

5. LICENSING & CONDUCT. Licensee will maintain any required provincial licensing and follow Salon rules for shared areas, sanitation, and hours.

6. TERMINATION. Either party may end this Agreement with written notice as set out in any addendum or as required by law.

7. GOVERNING LAW. {{governingLaw}}

8. ADDITIONAL TERMS.
{{additionalTerms}}

Acknowledged by Licensee: {{tenantName}} ({{tenantEmail}})`;

    case "BC_BOOTH":
      return `BRITISH COLUMBIA BOOTH / STATION AGREEMENT

This Agreement is entered into as of {{leaseSignDate}} between {{landlordPartyLine}} ("Salon"), operating {{salonName}} at {{locationAddress}}, and {{tenantName}} ("Licensee").

1. PREMISES. Salon grants Licensee use of booth/station {{suiteName}} at {{locationName}} for Licensee's independent personal-services business.

2. FEE. Licensee shall pay {{monthlyRent}} per {{billingCadenceLabel}}, due {{chargeDaysLabel}}. {{workScheduleNote}}

3. TERM. Continues until {{leaseEndDate}}, unless ended earlier as permitted by this Agreement and applicable British Columbia law.

4. INDEPENDENT CONTRACTOR. Licensee is an independent contractor, not an employee of Salon. Licensee handles their own bookings, supplies, insurance, and tax filings (including GST/HST where required).

5. LICENSING & CONDUCT. Licensee will keep required licences current and follow Salon sanitation, access, and shared-space rules.

6. TERMINATION. Either party may terminate with written notice as set out in any addendum or as required by law.

7. GOVERNING LAW. {{governingLaw}}

8. ADDITIONAL TERMS.
{{additionalTerms}}

Acknowledged by Licensee: {{tenantName}} ({{tenantEmail}})`;

    case "TEXAS_BOOTH":
      return `TEXAS BOOTH RENTAL AGREEMENT

This Agreement is entered into as of {{leaseSignDate}} between {{landlordPartyLine}} ("Salon Owner"), operating {{salonName}} at {{locationAddress}}, and {{tenantName}} ("Renter").

1. PREMISES. Renter is granted use of booth/suite {{suiteName}} at {{locationName}} for Renter's independent beauty or personal-care business.

2. RENT. Renter shall pay {{monthlyRent}} per {{billingCadenceLabel}}, due {{chargeDaysLabel}}. {{workScheduleNote}}

3. TERM. Continues until {{leaseEndDate}}, unless terminated as provided herein.

4. INDEPENDENT CONTRACTOR. Renter is an independent contractor, not an employee of Salon Owner.

5. LICENSING. Renter will maintain any Texas Department of Licensing and Regulation (TDLR) or other required licences and follow Salon Owner's posted rules for shared areas and sanitation.

6. TERMINATION. Either party may terminate with written notice as permitted by Texas law and any signed addendum.

7. GOVERNING LAW. {{governingLaw}}

8. ADDITIONAL TERMS.
{{additionalTerms}}

Acknowledged by Renter: {{tenantName}} ({{tenantEmail}})`;

    case "FLORIDA_BOOTH":
      return `FLORIDA BOOTH RENTAL AGREEMENT

This Agreement is entered into as of {{leaseSignDate}} between {{landlordPartyLine}} ("Salon Owner"), operating {{salonName}} at {{locationAddress}}, and {{tenantName}} ("Renter").

1. PREMISES. Renter is granted use of booth/suite {{suiteName}} at {{locationName}} for Renter's independent beauty or personal-care business.

2. RENT. Renter shall pay {{monthlyRent}} per {{billingCadenceLabel}}, due {{chargeDaysLabel}}. {{workScheduleNote}}

3. TERM. Continues until {{leaseEndDate}}, unless terminated as provided herein.

4. INDEPENDENT CONTRACTOR. Renter is an independent contractor, not an employee of Salon Owner.

5. LICENSING. Renter will maintain any Florida DBPR or other required licences and follow Salon Owner's posted rules for shared areas and sanitation.

6. TERMINATION. Either party may terminate with written notice as permitted by Florida law and any signed addendum.

7. GOVERNING LAW. {{governingLaw}}

8. ADDITIONAL TERMS.
{{additionalTerms}}

Acknowledged by Renter: {{tenantName}} ({{tenantEmail}})`;
  }
}

function fillPlaceholders(
  body: string,
  p: LeasePlaceholders,
  leaseSignDate: string,
  opts?: { additionalTermsWhenEmpty?: string },
): string {
  const emptyAt = opts?.additionalTermsWhenEmpty ?? "None specified.";
  const additionalBlock = p.additionalTerms?.trim() ? p.additionalTerms : emptyAt;
  return (
    body
      .replace(/\{\{tenantName\}\}/g, p.tenantName)
      .replace(/\{\{tenantEmail\}\}/g, p.tenantEmail || "—")
      .replace(/\{\{suiteName\}\}/g, p.suiteName)
      .replace(/\{\{locationName\}\}/g, p.locationName)
      .replace(/\{\{locationAddress\}\}/g, p.locationAddress)
      .replace(/\{\{landlordName\}\}/g, p.landlordName)
      .replace(/\{\{landlordPartyLine\}\}/g, p.landlordPartyLine)
      .replace(/\{\{coOwnerName\}\}/g, p.coOwnerName)
      .replace(/\{\{coOwnerJoin\}\}/g, p.coOwnerJoin)
      .replace(/\{\{salonName\}\}/g, p.salonName)
      .replace(/\{\{monthlyRent\}\}/g, p.monthlyRent)
      .replace(/\{\{billingCadenceLabel\}\}/g, p.billingCadenceLabel)
      .replace(/\{\{leaseEndDate\}\}/g, p.leaseEndDate)
      .replace(/\{\{chargeDaysLabel\}\}/g, p.chargeDaysLabel)
      .replace(/\{\{workScheduleNote\}\}/g, p.workScheduleNote || "—")
      .replace(/\{\{additionalTerms\}\}/g, additionalBlock)
      .replace(/\{\{governingLaw\}\}/g, p.governingLaw)
      .replaceAll("{{leaseSignDate}}", leaseSignDate)
  );
}

function normalizeLeaseTemplateKey(
  templateKey: string | null | undefined,
): LeaseTemplateKey {
  return LEASE_TEMPLATE_KEYS.includes(templateKey as LeaseTemplateKey)
    ? (templateKey as LeaseTemplateKey)
    : "BOOTH_RENTAL_STANDARD";
}

export function renderLeaseAgreement(
  templateKey: string | null | undefined,
  args: {
    tenantName: string;
    tenantEmail: string | null;
    suiteName: string;
    locationName: string;
    /** Primary location address line (Owner info / first location on file). */
    locationAddress: string;
    landlordDisplayName: string;
    /** Optional second owner; included in {{landlordPartyLine}} and standard template party lines. */
    coOwnerDisplayName?: string | null;
    salonName: string;
    monthlyRent: number;
    billingCadenceLabel: string;
    leaseEndsAt: Date | null;
    billingMonthlyChargeDays: string | null;
    billingWorkScheduleNote: string | null;
    leaseAdditionalTerms: string | null;
  },
  options?: {
    ownerCustomBody?: string | null;
    terminology?: AgreementTerminology;
    governingLawNote?: string | null;
    jurisdictionState?: string | null;
  },
): string {
  const terminology = normalizeAgreementTerminology(options?.terminology ?? "LEASE");
  const governingLaw = buildGoverningLawLine(options?.governingLawNote, options?.jurisdictionState);
  const key = normalizeLeaseTemplateKey(templateKey);
  const isCustom = key === "OWNER_CUSTOM";
  const rawCustom = options?.ownerCustomBody?.trim() || "";
  const bodyTemplate = isCustom
    ? rawCustom ||
      "Your custom agreement is empty. Add your full text under Contracts → Template (Custom — full agreement)."
    : templateBody(key, terminology);
  const hadAdditionalPlaceholder = /\{\{\s*additionalTerms\s*\}\}/.test(bodyTemplate);
  const hadGoverningPlaceholder = /\{\{\s*governingLaw\s*\}\}/.test(bodyTemplate);
  const leaseSignDate = new Date().toLocaleDateString();

  const days = normalizeChargeDays(args.billingMonthlyChargeDays);
  const chargeDaysLabel = formatChargeDaysLabel(days);
  const workScheduleNote =
    args.billingWorkScheduleNote?.trim() ||
    "Follow salon posted hours unless otherwise agreed in writing.";

  const leaseEndDate = args.leaseEndsAt
    ? args.leaseEndsAt.toLocaleDateString()
    : "month-to-month (no fixed end date in system)";

  const addendum = args.leaseAdditionalTerms?.trim() || "";
  const landlord = args.landlordDisplayName;
  const co = args.coOwnerDisplayName?.trim() || "";
  const landlordPartyLine = co ? `${landlord} and ${co}` : landlord;
  const coOwnerJoin = co ? ` and ${co}` : "";
  const p: LeasePlaceholders = {
    tenantName: args.tenantName,
    tenantEmail: args.tenantEmail || "",
    suiteName: args.suiteName,
    locationName: args.locationName,
    locationAddress: args.locationAddress?.trim() || "—",
    landlordName: landlord,
    landlordPartyLine,
    coOwnerName: co,
    coOwnerJoin,
    salonName: args.salonName,
    monthlyRent: `$${args.monthlyRent.toFixed(2)}`,
    billingCadenceLabel: args.billingCadenceLabel,
    leaseEndDate,
    chargeDaysLabel,
    workScheduleNote,
    additionalTerms: addendum,
    governingLaw,
  };

  let out = fillPlaceholders(bodyTemplate, p, leaseSignDate, {
    additionalTermsWhenEmpty: isCustom ? "" : "None specified.",
  });

  if (isCustom && !hadGoverningPlaceholder) {
    out += `\n\nGOVERNING LAW.\n${governingLaw}\n`;
  }

  if (isCustom && !hadAdditionalPlaceholder && addendum) {
    out += `\n\n--- Addendum ---\n${addendum}`;
  }

  return out;
}

export function normalizeChargeDays(raw: string | null | undefined): number[] {
  if (!raw?.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const days = parsed
      .map((n) => Number(n))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 28);
    return [...new Set(days)].sort((a, b) => a - b).slice(0, 4);
  } catch {
    return [];
  }
}

export function formatChargeDaysLabel(days: number[]): string {
  if (days.length === 0) {
    return "standard due dates (set per invoice or salon default)";
  }
  if (days.length === 1) {
    return `day ${days[0]} of each month`;
  }
  return `days ${days.join(", ")} of each month`;
}
