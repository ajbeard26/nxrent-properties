/** Split a single display name for admin UIs (no separate legal-name fields on SalonOwner). */
export function splitPersonDisplayName(raw: string | null | undefined): { firstName: string; lastName: string } {
  const s = raw?.trim() ?? "";
  if (!s) return { firstName: "—", lastName: "—" };
  const parts = s.split(/\s+/);
  if (parts.length === 1) return { firstName: parts[0]!, lastName: "—" };
  return { firstName: parts[0]!, lastName: parts.slice(1).join(" ") };
}
