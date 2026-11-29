export const AGREEMENT_STATUS_VALUES = [
  "DRAFT",
  "AWAITING",
  "PARTIAL",
  "COMPLETED",
  "DECLINED",
  "CANCELED",
  "EXPIRED",
  "ARCHIVED",
] as const;

type AgreementStatusCode = (typeof AGREEMENT_STATUS_VALUES)[number];

const AGREEMENT_STATUS_LABELS: Record<AgreementStatusCode, string> = {
  DRAFT: "Draft",
  AWAITING: "Awaiting signatures",
  PARTIAL: "Partially signed",
  COMPLETED: "Completed",
  DECLINED: "Declined",
  CANCELED: "Canceled",
  EXPIRED: "Expired",
  ARCHIVED: "Archived",
};

const AGREEMENT_TYPE_LABELS: Record<string, string> = {
  SUITE_RENTAL: "Salon suite rental",
  BOOTH_RENTAL: "Booth rental",
  INDEPENDENT_CONTRACTOR: "Independent contractor",
  RENTAL_RENEWAL: "Rental renewal",
  RULES_POLICIES: "Salon rules & policies",
  PAYMENT_AUTHORIZATION: "Payment authorization",
  SECURITY_DEPOSIT: "Security deposit",
  TERMINATION_NOTICE: "Rental termination notice",
  PROPERTY_LEASE: "Property lease",
  GENERAL_BUSINESS: "General business",
  CUSTOM: "Custom",
};

export function isAgreementStatus(value: unknown): value is AgreementStatusCode {
  return typeof value === "string" && (AGREEMENT_STATUS_VALUES as readonly string[]).includes(value);
}

export function agreementStatusLabel(status: string): string {
  return AGREEMENT_STATUS_LABELS[status as AgreementStatusCode] ?? status;
}

export function agreementTypeLabel(type: string): string {
  return AGREEMENT_TYPE_LABELS[type] ?? type;
}

/** KPI buckets for the agreements dashboard. */
export type AgreementKpiKey =
  | "total"
  | "draft"
  | "awaiting"
  | "partial"
  | "completed"
  | "expiring"
  | "expired"
  | "declined"
  | "canceled";

export const AGREEMENT_KPI_META: Array<{ key: AgreementKpiKey; label: string; status?: AgreementStatusCode }> = [
  { key: "total", label: "Total documents" },
  { key: "draft", label: "Drafts", status: "DRAFT" },
  { key: "awaiting", label: "Awaiting signatures", status: "AWAITING" },
  { key: "partial", label: "Partially signed", status: "PARTIAL" },
  { key: "completed", label: "Completed", status: "COMPLETED" },
  { key: "expiring", label: "Expiring soon" },
  { key: "expired", label: "Expired", status: "EXPIRED" },
  { key: "declined", label: "Declined", status: "DECLINED" },
  { key: "canceled", label: "Canceled", status: "CANCELED" },
];
