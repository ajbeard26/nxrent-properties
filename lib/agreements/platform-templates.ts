import { AGREEMENT_MERGE_TAGS, mergeTagToken } from "@/lib/agreements/merge-tags";

export const AGREEMENT_LEGAL_DISCLAIMER =
  "This template is a starter provided by NXRENT for convenience. It is not attorney-approved legal advice. Have a qualified attorney review any agreement before use.";

type PlatformTemplateDef = {
  platformKey: string;
  name: string;
  agreementType: string;
  description: string;
  bodyHtml: string;
};

function p(...parts: string[]) {
  return parts.map((t) => `<p>${t}</p>`).join("");
}

function heading(text: string) {
  return `<h2>${text}</h2>`;
}

function clause(title: string, body: string) {
  return `${heading(title)}${p(body)}`;
}

const commonParties = p(
  `This agreement is between ${mergeTagToken("salon_name")} (“Salon”), located at ${mergeTagToken("salon_address")}, represented by ${mergeTagToken("owner_name")}, and ${mergeTagToken("renter_name")} (“Renter”), email ${mergeTagToken("renter_email")}, phone ${mergeTagToken("renter_phone")}.`,
);

const commonSpace = p(
  `Renter is granted use of ${mergeTagToken("suite_number")} at the Salon premises subject to the terms below.`,
);

const commonRent = p(
  `Rent is ${mergeTagToken("rental_amount")} payable ${mergeTagToken("payment_frequency")}. A security deposit of ${mergeTagToken("security_deposit")} may be held as permitted by applicable law.`,
);

const commonTerm = p(
  `The term begins on ${mergeTagToken("agreement_start_date")} and ends on ${mergeTagToken("agreement_end_date")}, unless earlier terminated under this agreement.`,
);

const commonSig = p(
  `By signing, each party confirms they have read this agreement and consent to electronic records and signatures. Signature date: ${mergeTagToken("signature_date")}.`,
);

const disclaimerBlock = `<p><em>${AGREEMENT_LEGAL_DISCLAIMER}</em></p><hr />`;

export const PLATFORM_TEMPLATE_DEFS: PlatformTemplateDef[] = [
  {
    platformKey: "SUITE_RENTAL",
    name: "Salon Suite Rental Agreement",
    agreementType: "SUITE_RENTAL",
    description: "Private suite rental with rent, deposit, and house rules.",
    bodyHtml:
      disclaimerBlock +
      heading("Salon Suite Rental Agreement") +
      commonParties +
      commonSpace +
      commonRent +
      commonTerm +
      clause(
        "Use of suite",
        "Renter may use the designated suite for professional beauty services as an independent business. Salon does not control Renter’s clients, pricing, or schedule.",
      ) +
      clause(
        "Conduct",
        "Renter will follow salon rules, maintain a professional environment, and keep the suite reasonably clean.",
      ) +
      commonSig,
  },
  {
    platformKey: "BOOTH_RENTAL",
    name: "Booth Rental Agreement",
    agreementType: "BOOTH_RENTAL",
    description: "Chair or booth rental with shared-floor terms.",
    bodyHtml:
      disclaimerBlock +
      heading("Booth Rental Agreement") +
      commonParties +
      commonSpace +
      commonRent +
      commonTerm +
      clause(
        "Booth access",
        "Renter may use the assigned booth/station during salon operating hours unless otherwise agreed in writing.",
      ) +
      clause(
        "Shared areas",
        "Common areas remain under Salon control. Renter will not store personal property in shared walkways.",
      ) +
      commonSig,
  },
  {
    platformKey: "INDEPENDENT_CONTRACTOR",
    name: "Independent Contractor Agreement",
    agreementType: "INDEPENDENT_CONTRACTOR",
    description: "IC framing for booth/suite operators.",
    bodyHtml:
      disclaimerBlock +
      heading("Independent Contractor Agreement") +
      commonParties +
      p(
        "Renter operates as an independent contractor, not an employee of Salon. Renter is responsible for their own taxes, licenses, insurance, and client relationships.",
      ) +
      commonSpace +
      commonRent +
      commonTerm +
      commonSig,
  },
  {
    platformKey: "RENTAL_RENEWAL",
    name: "Rental Renewal Agreement",
    agreementType: "RENTAL_RENEWAL",
    description: "Extend an existing rental term and confirm rent.",
    bodyHtml:
      disclaimerBlock +
      heading("Rental Renewal Agreement") +
      commonParties +
      p(
        `The parties renew the prior rental arrangement for suite/booth ${mergeTagToken("suite_number")} on the terms below.`,
      ) +
      commonRent +
      commonTerm +
      clause(
        "Prior terms",
        "Except as modified here, prior written house rules and rental terms remain in effect.",
      ) +
      commonSig,
  },
  {
    platformKey: "RULES_POLICIES",
    name: "Salon Rules & Policies",
    agreementType: "RULES_POLICIES",
    description: "House rules acknowledgment for renters.",
    bodyHtml:
      disclaimerBlock +
      heading("Salon Rules & Policies") +
      commonParties +
      clause(
        "Hours & access",
        "Renter will respect posted hours, security procedures, and guest policies at the Salon.",
      ) +
      clause(
        "Cleanliness & products",
        "Renter is responsible for cleaning their station and disposing of waste properly. Hazardous materials must be handled per law.",
      ) +
      clause(
        "Acknowledgment",
        "Renter acknowledges these rules as a condition of continued access to the premises.",
      ) +
      commonSig,
  },
  {
    platformKey: "PAYMENT_AUTHORIZATION",
    name: "Payment Authorization Agreement",
    agreementType: "PAYMENT_AUTHORIZATION",
    description: "Authorize recurring rent collection methods.",
    bodyHtml:
      disclaimerBlock +
      heading("Payment Authorization Agreement") +
      commonParties +
      p(
        `Renter authorizes Salon to collect rent of ${mergeTagToken("rental_amount")} on a ${mergeTagToken("payment_frequency")} basis using the payment method on file, subject to applicable processor terms.`,
      ) +
      clause(
        "Failed payments",
        "If a payment fails, Salon may retry or request an alternate method as allowed by law and Salon policy.",
      ) +
      commonSig,
  },
  {
    platformKey: "SECURITY_DEPOSIT",
    name: "Security Deposit Agreement",
    agreementType: "SECURITY_DEPOSIT",
    description: "Document deposit amount and return conditions.",
    bodyHtml:
      disclaimerBlock +
      heading("Security Deposit Agreement") +
      commonParties +
      p(
        `Renter will provide a security deposit of ${mergeTagToken("security_deposit")} related to ${mergeTagToken("suite_number")}.`,
      ) +
      clause(
        "Use of deposit",
        "Salon may apply the deposit to unpaid rent or documented damage beyond normal wear, as permitted by law.",
      ) +
      clause(
        "Return",
        "Any remaining deposit will be returned according to applicable law after Renter vacates and keys/access are returned.",
      ) +
      commonSig,
  },
  {
    platformKey: "TERMINATION_NOTICE",
    name: "Rental Termination Notice",
    agreementType: "TERMINATION_NOTICE",
    description: "Notice to end a rental relationship.",
    bodyHtml:
      disclaimerBlock +
      heading("Rental Termination Notice") +
      commonParties +
      p(
        `This notice concerns the rental of ${mergeTagToken("suite_number")}. The rental arrangement will end on ${mergeTagToken("agreement_end_date")}.`,
      ) +
      clause(
        "Move-out",
        "Renter will remove personal property, return access credentials, and leave the space in broom-clean condition.",
      ) +
      clause(
        "Final amounts",
        "Outstanding rent, fees, or deposit reconciliation will be handled separately as permitted by law.",
      ) +
      commonSig,
  },
  {
    platformKey: "PROPERTY_LEASE",
    name: "Property Lease Agreement",
    agreementType: "PROPERTY_LEASE",
    description: "Residential or commercial unit lease for NXRENT Properties.",
    bodyHtml:
      disclaimerBlock +
      heading("Property Lease Agreement") +
      p(
        `This lease is between ${mergeTagToken("owner_name")} (“Landlord”) for the property at ${mergeTagToken("salon_address")} (${mergeTagToken("salon_name")}), and ${mergeTagToken("renter_name")} (“Tenant”), email ${mergeTagToken("renter_email")}, phone ${mergeTagToken("renter_phone")}.`,
      ) +
      p(
        `Tenant is granted exclusive use of unit ${mergeTagToken("suite_number")} subject to the terms below.`,
      ) +
      p(
        `Agreed rent is ${mergeTagToken("rental_amount")} payable ${mergeTagToken("payment_frequency")}. A security deposit of ${mergeTagToken("security_deposit")} may be held as permitted by applicable law.`,
      ) +
      commonTerm +
      clause(
        "Use of premises",
        "Tenant will use the unit only for lawful residential or commercial purposes consistent with the unit type and local ordinances. Tenant will not assign or sublet without Landlord’s written consent.",
      ) +
      clause(
        "Care and access",
        "Tenant will keep the unit reasonably clean and undamaged (normal wear excepted), promptly report needed repairs, and allow Landlord reasonable access for inspections, repairs, or showings after notice except in emergencies.",
      ) +
      clause(
        "Utilities and rules",
        "Unless otherwise agreed in writing, Tenant is responsible for utilities serving the unit. Tenant will follow building rules, quiet hours, and any attached addenda.",
      ) +
      commonSig,
  },
  {
    platformKey: "GENERAL_BUSINESS",
    name: "General Business Agreement",
    agreementType: "GENERAL_BUSINESS",
    description: "Flexible business terms between salon and renter.",
    bodyHtml:
      disclaimerBlock +
      heading("General Business Agreement") +
      commonParties +
      clause(
        "Purpose",
        "The parties agree to the business terms described in this document regarding services or space related to the Salon.",
      ) +
      commonTerm +
      clause(
        "Entire agreement",
        "This document, including any attached schedules, is the entire agreement on this subject unless a later signed writing modifies it.",
      ) +
      commonSig,
  },
  {
    platformKey: "CUSTOM_BLANK",
    name: "Custom Blank Document",
    agreementType: "CUSTOM",
    description: "Blank starter with merge tags for custom drafting.",
    bodyHtml:
      disclaimerBlock +
      heading("Agreement") +
      commonParties +
      p("Describe the terms of this agreement below.") +
      p(
        `Space: ${mergeTagToken("suite_number")}. Rent: ${mergeTagToken("rental_amount")} (${mergeTagToken("payment_frequency")}). Deposit: ${mergeTagToken("security_deposit")}.`,
      ) +
      commonTerm +
      commonSig,
  },
];

export const PLATFORM_TEMPLATE_MERGE_TAGS = [...AGREEMENT_MERGE_TAGS];
