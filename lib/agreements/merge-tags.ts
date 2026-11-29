export const AGREEMENT_MERGE_TAGS = [
  "salon_name",
  "salon_address",
  "owner_name",
  "renter_name",
  "renter_email",
  "renter_phone",
  "suite_number",
  "rental_amount",
  "payment_frequency",
  "security_deposit",
  "agreement_start_date",
  "agreement_end_date",
  "signature_date",
] as const;

export type AgreementMergeTag = (typeof AGREEMENT_MERGE_TAGS)[number];

export const AGREEMENT_MERGE_TAG_LABELS: Record<AgreementMergeTag, string> = {
  salon_name: "Salon name",
  salon_address: "Salon address",
  owner_name: "Owner name",
  renter_name: "Renter name",
  renter_email: "Renter email",
  renter_phone: "Renter phone",
  suite_number: "Suite / booth",
  rental_amount: "Rental amount",
  payment_frequency: "Payment frequency",
  security_deposit: "Security deposit",
  agreement_start_date: "Agreement start",
  agreement_end_date: "Agreement end",
  signature_date: "Signature date",
};

export const AGREEMENT_MERGE_TAG_GROUPS: ReadonlyArray<{
  label: string;
  tags: readonly AgreementMergeTag[];
}> = [
  { label: "Renter", tags: ["renter_name", "renter_email", "renter_phone", "suite_number"] },
  { label: "Workspace", tags: ["salon_name", "salon_address", "owner_name"] },
  {
    label: "Agreement",
    tags: [
      "rental_amount",
      "payment_frequency",
      "security_deposit",
      "agreement_start_date",
      "agreement_end_date",
      "signature_date",
    ],
  },
];

const TAG_RE = /\{\{\s*([a-z0-9_]+)\s*\}\}/gi;

export function mergeTagToken(tag: AgreementMergeTag | string): string {
  return `{{${tag}}}`;
}

export function extractMergeTags(html: string): string[] {
  const found = new Set<string>();
  for (const match of html.matchAll(TAG_RE)) {
    const key = String(match[1] || "").toLowerCase();
    if ((AGREEMENT_MERGE_TAGS as readonly string[]).includes(key)) found.add(key);
  }
  return [...found];
}

export type AgreementMergeContext = Partial<Record<AgreementMergeTag, string | null | undefined>>;

export function applyMergeTags(html: string, ctx: AgreementMergeContext): string {
  return html.replace(TAG_RE, (_full, rawKey: string) => {
    const key = rawKey.toLowerCase() as AgreementMergeTag;
    if (!(AGREEMENT_MERGE_TAGS as readonly string[]).includes(key)) return `{{${rawKey}}}`;
    const value = ctx[key];
    if (value == null || String(value).trim() === "") return `{{${key}}}`;
    return escapeHtml(String(value));
  });
}

export function missingRequiredMergeTags(
  html: string,
  ctx: AgreementMergeContext,
  required: readonly AgreementMergeTag[] = ["salon_name", "renter_name"],
): AgreementMergeTag[] {
  const used = new Set(extractMergeTags(html));
  return required.filter((tag) => used.has(tag) && !String(ctx[tag] ?? "").trim());
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
