/** Growth+ document buckets for renter uploads and owner vault organization. */

export const TENANT_DOC_CATEGORY_OPTIONS = [
  { id: "HEADSHOT", label: "Headshot" },
  { id: "LICENSE", label: "Professional license" },
  { id: "CE", label: "Continuing education" },
  { id: "INSURANCE", label: "Insurance" },
  { id: "W9_TAX", label: "W-9 / tax" },
  { id: "LEASE", label: "Lease or agreement" },
  { id: "OTHER", label: "Other" },
] as const;

/** Common salon and personal-care credentials. Exact titles vary by state. */
export const PROFESSIONAL_LICENSE_LABEL_OPTIONS = [
  "Cosmetology license",
  "Manicurist / nail technician license",
  "Barber license",
  "Esthetician license",
  "Hair designer license",
  "Master cosmetologist license",
  "Massage therapy license",
] as const;

const PROFESSIONAL_LICENSE_LABEL_PATTERN =
  /\b(cosmetolog(?:y|ist)|manicurist|nail\s*(?:tech(?:nician)?|license)|barber|esthetician|aesthetician|hair\s*designer|massage\s*therap(?:y|ist))\b/i;

export function looksLikeProfessionalLicenseLabel(raw: string | null | undefined): boolean {
  return PROFESSIONAL_LICENSE_LABEL_PATTERN.test(raw?.trim() ?? "");
}

export type TenantDocCategoryId = (typeof TENANT_DOC_CATEGORY_OPTIONS)[number]["id"];

const ALLOWED = new Set<string>(TENANT_DOC_CATEGORY_OPTIONS.map((o) => o.id));

export function normalizeTenantDocCategory(raw: unknown): TenantDocCategoryId | null {
  const s = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  if (!s || !ALLOWED.has(s)) return null;
  return s as TenantDocCategoryId;
}

export function tenantDocCategoryLabel(id: string | null | undefined): string | null {
  if (!id) return null;
  const row = TENANT_DOC_CATEGORY_OPTIONS.find((o) => o.id === id);
  return row?.label ?? id;
}
