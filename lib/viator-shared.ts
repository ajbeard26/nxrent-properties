/** Client-safe Viator types and display helpers (no Prisma / server-only). */

export const VIATOR_API_VERSION = "2.0";

export const VIATOR_FEATURED_DESTINATIONS = [
  { id: "684", label: "Las Vegas" },
  { id: "687", label: "New York City" },
  { id: "661", label: "Los Angeles" },
  { id: "662", label: "Orlando" },
  { id: "651", label: "San Francisco" },
  { id: "673", label: "Miami" },
] as const;

const VIATOR_CITY_ALIASES: Record<string, string> = {
  "las vegas": "684",
  vegas: "684",
  "new york": "687",
  "new york city": "687",
  nyc: "687",
  manhattan: "687",
  brooklyn: "687",
  "los angeles": "661",
  hollywood: "661",
  orlando: "662",
  "san francisco": "651",
  miami: "673",
  "miami beach": "673",
};

function normalizeCityKey(city: string) {
  return city
    .trim()
    .toLowerCase()
    .replace(/[.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Featured Viator chip for a salon or suite city, when the name is one we already list. */
export function matchViatorDestination(city: string | null | undefined) {
  const key = normalizeCityKey(city ?? "");
  if (!key) return null;
  const id = VIATOR_CITY_ALIASES[key];
  if (!id) return null;
  return VIATOR_FEATURED_DESTINATIONS.find((dest) => dest.id === id) ?? null;
}

export type ViatorProductSummary = {
  productCode: string;
  title: string;
  description?: string;
  productUrl?: string;
  images?: {
    isCover?: boolean;
    caption?: string;
    variants?: { url?: string; width?: number; height?: number }[];
  }[];
  reviews?: {
    totalReviews?: number;
    combinedAverageRating?: number;
  };
  duration?: {
    fixedDurationInMinutes?: number;
    variableDurationFromMinutes?: number;
    variableDurationToMinutes?: number;
  };
  pricing?: {
    summary?: {
      fromPrice?: number;
      fromPriceBeforeDiscount?: number;
    };
    currency?: string;
  };
  flags?: string[];
};

export type ViatorSearchResult = {
  products: ViatorProductSummary[];
  totalCount: number;
};

export function viatorCoverImageUrl(product: ViatorProductSummary): string | null {
  const images = product.images ?? [];
  const cover = images.find((img) => img.isCover) ?? images[0];
  const variants = (cover?.variants ?? []).filter((v) => v.url?.trim());
  if (!variants.length) return null;
  variants.sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
  return variants[0]?.url ?? null;
}

export function viatorFormatDuration(product: ViatorProductSummary): string | null {
  const d = product.duration;
  if (!d) return null;
  if (d.fixedDurationInMinutes) return formatMinutes(d.fixedDurationInMinutes);
  if (d.variableDurationFromMinutes && d.variableDurationToMinutes) {
    return `${formatMinutes(d.variableDurationFromMinutes)} – ${formatMinutes(d.variableDurationToMinutes)}`;
  }
  if (d.variableDurationFromMinutes) return `${formatMinutes(d.variableDurationFromMinutes)}+`;
  return null;
}

function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem ? `${hours}h ${rem}m` : `${hours}h`;
}

export function viatorFormatPrice(product: ViatorProductSummary): string | null {
  const price = product.pricing?.summary?.fromPrice;
  const currency = product.pricing?.currency ?? "USD";
  if (price == null || !Number.isFinite(price)) return null;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: typeof currency === "string" ? currency : "USD",
      maximumFractionDigits: 0,
    }).format(price);
  } catch {
    return `$${Math.round(price)}`;
  }
}

export function viatorFlagLabel(flag: string): string | null {
  switch (flag) {
    case "FREE_CANCELLATION":
      return "Free cancellation";
    case "LIKELY_TO_SELL_OUT":
      return "Popular";
    case "PRIVATE_TOUR":
      return "Private";
    default:
      return null;
  }
}
