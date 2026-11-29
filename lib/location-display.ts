/** Shared formatting for Location address + phone across owner UI, public pages, and PDFs. */

type LocationAddressFields = {
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
  phone?: string | null;
};

export function formatLocationCityLine(
  loc: Pick<LocationAddressFields, "city" | "state" | "zipCode">,
): string {
  const cityState = [loc.city, loc.state]
    .filter((x) => typeof x === "string" && x.trim())
    .map((x) => String(x).trim())
    .join(", ");
  const zip = loc.zipCode?.trim() || "";
  return [cityState, zip].filter(Boolean).join(" ").trim();
}

/** Display lines: street, city/state/zip, then phone (if set). */
export function buildPublicLocationLines(loc: LocationAddressFields): string[] {
  const lines: string[] = [];
  if (loc.address?.trim()) lines.push(loc.address.trim());
  const cityLine = formatLocationCityLine(loc);
  if (cityLine) lines.push(cityLine);
  if (loc.phone?.trim()) lines.push(loc.phone.trim());
  return lines;
}

/** Single-line address for leases, onboarding, contracts hints. */
export function formatLocationAddressLine(loc: LocationAddressFields | null | undefined): string {
  if (!loc) return "—";
  const bits = buildPublicLocationLines(loc);
  return bits.length ? bits.join(", ") : "—";
}

export function locationMapQuery(loc: LocationAddressFields, fallbackTitle: string): string {
  const cityLine = formatLocationCityLine(loc);
  const parts = [loc.address?.trim(), cityLine].filter(Boolean);
  return parts.join(", ").trim() || fallbackTitle;
}

export function locationTelHref(phone: string | null | undefined): string | null {
  const raw = phone?.trim();
  if (!raw) return null;
  const digits = raw.replace(/[^\d+]/g, "");
  if (digits.length < 7) return null;
  return `tel:${digits}`;
}
