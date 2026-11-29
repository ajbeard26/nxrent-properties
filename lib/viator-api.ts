import "server-only";

/**
 * Viator Partner API — server-only (Affiliate Basic Access).
 * @see https://docs.viator.com/partner-api/technical/
 */

import { getViatorRuntimeConfig } from "@/lib/viator-config";
import {
  VIATOR_API_VERSION,
  VIATOR_FEATURED_DESTINATIONS,
  type ViatorProductSummary,
  type ViatorSearchResult,
} from "@/lib/viator-shared";

async function viatorFetch<T>(
  path: string,
  init: RequestInit & { json?: unknown } = {},
): Promise<T> {
  const { apiKey, apiBaseUrl, campaignValue } = await getViatorRuntimeConfig();
  if (!apiKey) {
    throw new Error("Viator API key is not configured");
  }

  const { json, headers: initHeaders, ...rest } = init;
  const headers = new Headers(initHeaders);
  headers.set("exp-api-key", apiKey);
  headers.set("Accept", `application/json;version=${VIATOR_API_VERSION}`);
  headers.set("Accept-Language", "en-US");
  if (json !== undefined) {
    headers.set("Content-Type", "application/json");
  }

  const campaignQuery = `campaign-value=${encodeURIComponent(campaignValue)}`;
  const url = `${apiBaseUrl}${path}${path.includes("?") ? "&" : "?"}${campaignQuery}`;
  const res = await fetch(url, {
    ...rest,
    headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
    cache: "no-store",
  });

  const text = await res.text();
  let payload: unknown;
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`Viator API invalid response (${res.status})`);
  }

  if (!res.ok) {
    const errBody = payload as { message?: string };
    const msg =
      typeof errBody.message === "string"
        ? errBody.message
        : `Viator API error (${res.status})`;
    throw new Error(msg);
  }

  return payload as T;
}

/** Search tours & activities by destination (Basic Access golden path). */
export async function viatorSearchByDestination(input: {
  destinationId: string;
  start?: number;
  count?: number;
  currency?: string;
}): Promise<ViatorSearchResult> {
  const start = Math.max(1, input.start ?? 1);
  const count = Math.min(50, Math.max(1, input.count ?? 12));

  const data = await viatorFetch<{ products?: ViatorProductSummary[]; totalCount?: number }>(
    "/products/search",
    {
      method: "POST",
      json: {
        filtering: { destination: input.destinationId },
        sorting: { sort: "TRAVELER_RATING", order: "DESCENDING" },
        pagination: { start, count },
        currency: input.currency ?? "USD",
      },
    },
  );

  return {
    products: data.products ?? [],
    totalCount: data.totalCount ?? 0,
  };
}

/** Free-text search for products (city name, activity, etc.). */
async function viatorFreetextProductSearch(input: {
  searchTerm: string;
  destinationId?: string;
  start?: number;
  count?: number;
  currency?: string;
}): Promise<ViatorSearchResult> {
  const term = input.searchTerm.trim();
  if (!term) {
    return { products: [], totalCount: 0 };
  }

  const start = Math.max(1, input.start ?? 1);
  const count = Math.min(50, Math.max(1, input.count ?? 12));

  const destinationId = input.destinationId?.trim();
  const productFiltering: Record<string, unknown> = {};
  if (destinationId) {
    productFiltering.destination = destinationId;
  }

  const data = await viatorFetch<{
    products?: { totalCount?: number; results?: ViatorProductSummary[] };
  }>("/search/freetext", {
    method: "POST",
    json: {
      searchTerm: term,
      ...(Object.keys(productFiltering).length ? { productFiltering } : {}),
      productSorting: { sort: "REVIEW_AVG_RATING", order: "DESCENDING" },
      searchTypes: [
        {
          searchType: "PRODUCTS",
          pagination: { start, count },
        },
      ],
      currency: input.currency ?? "USD",
    },
  });

  return {
    products: data.products?.results ?? [],
    totalCount: data.products?.totalCount ?? 0,
  };
}

function filterProductsByTerm(products: ViatorProductSummary[], term: string): ViatorProductSummary[] {
  const needle = term.trim().toLowerCase();
  if (!needle) return products;
  return products.filter((product) => {
    const haystack = `${product.title ?? ""} ${product.description ?? ""}`.toLowerCase();
    return haystack.includes(needle);
  });
}

/** Free-text search with a destination-catalog fallback when Viator freetext is unavailable. */
export async function viatorSearchByText(input: {
  searchTerm: string;
  destinationId?: string;
  start?: number;
  count?: number;
  currency?: string;
}): Promise<ViatorSearchResult> {
  const term = input.searchTerm.trim();
  if (!term) {
    return { products: [], totalCount: 0 };
  }

  const start = Math.max(1, input.start ?? 1);
  const count = Math.min(50, Math.max(1, input.count ?? 12));
  const destinationId =
    input.destinationId?.trim() || VIATOR_FEATURED_DESTINATIONS[0].id;

  try {
    const result = await viatorFreetextProductSearch({
      searchTerm: term,
      destinationId,
      start,
      count,
      currency: input.currency,
    });
    if (result.products.length > 0 || result.totalCount > 0) {
      return result;
    }
  } catch {
    // Fall back to filtering the destination catalog below.
  }

  const catalog = await viatorSearchByDestination({
    destinationId,
    start: 1,
    count: 50,
    currency: input.currency,
  });
  const filtered = filterProductsByTerm(catalog.products, term);
  return {
    products: filtered.slice(start - 1, start - 1 + count),
    totalCount: filtered.length,
  };
}

export async function viatorConfigured(): Promise<boolean> {
  const { apiKey } = await getViatorRuntimeConfig();
  return Boolean(apiKey);
}
