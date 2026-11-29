/**
 * Owner email template merge tags (`{{salonName}}`, etc.).
 * Lookup is case-insensitive and accepts common aliases so custom subjects
 * like `{{salonname}}` still resolve.
 */

const TAG_ALIASES: Record<string, string> = {
  salonname: "salonName",
  salon_name: "salonName",
  salon: "salonName",
  tenantname: "tenantName",
  tenant_name: "tenantName",
  rentername: "tenantName",
  renter_name: "tenantName",
  duedate: "dueDate",
  due_date: "dueDate",
  dayspastdue: "daysPastDue",
  days_past_due: "daysPastDue",
  daysuntildue: "daysUntilDue",
  days_until_due: "daysUntilDue",
  portallink: "portalLink",
  portal_link: "portalLink",
  portalurl: "portalLink",
  portal_url: "portalLink",
};

function normalizeTagKey(raw: string): string {
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase().replace(/[\s-]+/g, "_");
  return TAG_ALIASES[lower] ?? TAG_ALIASES[lower.replace(/_/g, "")] ?? trimmed;
}

/** Replace `{{tag}}` placeholders. Unknown tags are left unchanged. */
export function applyEmailMergeTags(template: string, tags: Record<string, string>): string {
  const byCanonical = new Map<string, string>();
  for (const [key, value] of Object.entries(tags)) {
    byCanonical.set(key, value);
    byCanonical.set(key.toLowerCase(), value);
    const aliased = normalizeTagKey(key);
    byCanonical.set(aliased, value);
    byCanonical.set(aliased.toLowerCase(), value);
  }

  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (full, rawKey: string) => {
    const canonical = normalizeTagKey(rawKey);
    return (
      byCanonical.get(canonical) ??
      byCanonical.get(canonical.toLowerCase()) ??
      byCanonical.get(rawKey) ??
      byCanonical.get(rawKey.toLowerCase()) ??
      full
    );
  });
}
