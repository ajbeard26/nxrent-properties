import { asOptionalTrimmedString } from "@/lib/api-input";

export const PROPERTY_UNIT_DETAIL_SELECT = {
  id: true,
  name: true,
  type: true,
  occupancyStatus: true,
  askingRentCents: true,
  squareFeet: true,
  bedrooms: true,
  bathrooms: true,
  floorLabel: true,
  whatsIncluded: true,
  description: true,
  archivedAt: true,
} as const;

function parseOptionalNonNegInt(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(/,/g, "").trim());
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.min(Math.floor(n), 1_000_000);
}

function parseOptionalNonNegFloat(value: unknown, max = 99): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(/,/g, "").trim());
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.min(Math.round(n * 10) / 10, max);
}

/** Parse optional unit detail fields from a JSON body. Undefined = omit from update. */
export function parsePropertyUnitDetailsFromBody(body: Record<string, unknown>): {
  squareFeet?: number | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  floorLabel?: string | null;
  whatsIncluded?: string | null;
  description?: string | null;
} {
  const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);
  const out: {
    squareFeet?: number | null;
    bedrooms?: number | null;
    bathrooms?: number | null;
    floorLabel?: string | null;
    whatsIncluded?: string | null;
    description?: string | null;
  } = {};

  if (has("squareFeet")) out.squareFeet = parseOptionalNonNegInt(body.squareFeet) ?? null;
  if (has("bedrooms")) out.bedrooms = parseOptionalNonNegFloat(body.bedrooms) ?? null;
  if (has("bathrooms")) out.bathrooms = parseOptionalNonNegFloat(body.bathrooms) ?? null;
  if (has("floorLabel")) out.floorLabel = asOptionalTrimmedString(body.floorLabel, { max: 80 });
  if (has("whatsIncluded")) {
    out.whatsIncluded = asOptionalTrimmedString(body.whatsIncluded, { max: 1000 });
  }
  if (has("description")) out.description = asOptionalTrimmedString(body.description, { max: 4000 });

  return out;
}

export function serializePropertyUnitDetails(unit: {
  squareFeet: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  floorLabel: string | null;
  whatsIncluded: string | null;
  description: string | null;
  archivedAt?: Date | null;
}) {
  return {
    squareFeet: unit.squareFeet,
    bedrooms: unit.bedrooms,
    bathrooms: unit.bathrooms,
    floorLabel: unit.floorLabel,
    whatsIncluded: unit.whatsIncluded,
    description: unit.description,
    archivedAt: unit.archivedAt?.toISOString() ?? null,
  };
}
