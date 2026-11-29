"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, Loader2, Search, Star } from "lucide-react";
import { logBenefitClick } from "@/lib/benefits-click-client";
import {
  matchViatorDestination,
  viatorFlagLabel,
  viatorFormatDuration,
  viatorFormatPrice,
  type ViatorProductSummary,
} from "@/lib/viator-shared";

type ViatorProductCard = {
  productCode: string;
  title: string;
  description: string | null;
  productUrl: string | null;
  imageUrl: string | null;
  rating: number | null;
  reviewCount: number | null;
  fromPrice: number | null;
  currency: string;
  flags: string[];
  durationMinutes: number | null;
};

type DestinationChip = { id: string; label: string };

type ViatorToursPanelProps = {
  apiPath: string;
  embedded?: boolean;
  /** Salon or suite city. Featured cities select a chip; other cities run a search. */
  defaultCity?: string | null;
  clickVariant?: "owner" | "renter";
  /** Optional section jump links shown on the right of the search row (renter portal). */
  sectionJumps?: { href: string; label: string }[];
};

function toSummary(product: ViatorProductCard): ViatorProductSummary {
  return {
    productCode: product.productCode,
    title: product.title,
    description: product.description ?? undefined,
    productUrl: product.productUrl ?? undefined,
    images: product.imageUrl
      ? [{ isCover: true, variants: [{ url: product.imageUrl, width: 400 }] }]
      : [],
    reviews: {
      combinedAverageRating: product.rating ?? undefined,
      totalReviews: product.reviewCount ?? undefined,
    },
    duration: product.durationMinutes
      ? { fixedDurationInMinutes: product.durationMinutes }
      : undefined,
    pricing: {
      summary: { fromPrice: product.fromPrice ?? undefined },
      currency: product.currency,
    },
    flags: product.flags,
  };
}

function ProductCard({
  product,
  onOpen,
}: {
  product: ViatorProductCard;
  onOpen?: (product: ViatorProductCard) => void;
}) {
  const summary = toSummary(product);
  const price = viatorFormatPrice(summary);
  const duration = viatorFormatDuration(summary);
  const flags = (product.flags ?? [])
    .map(viatorFlagLabel)
    .filter((v): v is string => Boolean(v))
    .slice(0, 2);

  const href = product.productUrl?.trim();
  const inner = (
    <>
      <div className="relative aspect-[16/10] overflow-hidden bg-slate-100">
        {product.imageUrl ? (
          <Image
            src={product.imageUrl}
            alt=""
            fill
            className="object-cover transition duration-300 group-hover:scale-[1.02]"
            sizes="(max-width: 640px) 100vw, (max-width: 1280px) 50vw, 25vw"
            unoptimized
          />
        ) : (
          <div className="flex h-full items-center justify-center text-xs font-medium text-slate-400">
            Viator experience
          </div>
        )}
      </div>
      <div className="flex flex-1 flex-col px-3.5 pb-3.5 pt-3">
        <h4 className="line-clamp-2 min-h-[2.5rem] text-[13px] font-semibold leading-snug text-slate-900 group-hover:text-blue-700">
          {product.title}
        </h4>
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-slate-500">
          {product.rating != null && product.rating > 0 ? (
            <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
              <Star size={12} className="fill-amber-400 text-amber-400" aria-hidden />
              {product.rating.toFixed(1)}
              {product.reviewCount ? (
                <span className="font-medium text-slate-400">({product.reviewCount.toLocaleString()})</span>
              ) : null}
            </span>
          ) : null}
          {duration ? <span>{duration}</span> : null}
          {flags.map((flag) => (
            <span key={flag} className="text-slate-400">
              {flag}
            </span>
          ))}
        </div>
        <div className="mt-auto flex items-center justify-between gap-3 pt-3">
          <p className="text-[13px] font-semibold text-slate-900">{price ? `From ${price}` : "See price"}</p>
          <span className="inline-flex items-center gap-0.5 text-[12px] font-semibold text-blue-600">
            Book
            <ArrowUpRight size={13} aria-hidden />
          </span>
        </div>
      </div>
    </>
  );

  if (!href) {
    return (
      <article className="flex h-full flex-col overflow-hidden rounded-[12px] border border-slate-200/80 bg-white opacity-70">
        {inner}
      </article>
    );
  }

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="group flex h-full flex-col overflow-hidden rounded-[12px] border border-slate-200/80 bg-white no-underline shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-blue-200"
      onClick={() => onOpen?.(product)}
    >
      {inner}
    </a>
  );
}

function ProductSkeleton() {
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
      <div className="aspect-[16/10] animate-pulse bg-slate-100" />
      <div className="space-y-2 p-4">
        <div className="h-4 w-4/5 animate-pulse rounded bg-slate-100" />
        <div className="h-3 w-1/2 animate-pulse rounded bg-slate-50" />
      </div>
    </div>
  );
}

export function ViatorToursPanel({
  apiPath,
  embedded = false,
  defaultCity,
  clickVariant,
  sectionJumps,
}: ViatorToursPanelProps) {
  const cityDefault = defaultCity?.trim() ?? "";
  const matchedCity = matchViatorDestination(cityDefault);
  const bootSearch = useRef(!matchedCity && cityDefault ? cityDefault : "");
  const [destinations, setDestinations] = useState<DestinationChip[]>([]);
  const [activeDestination, setActiveDestination] = useState<string>(matchedCity?.id ?? "684");
  const [searchTerm, setSearchTerm] = useState(!matchedCity && cityDefault ? cityDefault : "");
  const [products, setProducts] = useState<ViatorProductCard[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (opts: {
      mode: "destination" | "search";
      destinationId?: string;
      searchTerm?: string;
      quiet?: boolean;
    }) => {
      if (!opts.quiet) setLoading(true);
      else setSearching(true);
      setError("");
      try {
        const res = await fetch(apiPath, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: opts.mode,
            destinationId: opts.destinationId,
            searchTerm: opts.searchTerm,
            start: 1,
            count: 12,
          }),
        });
        const raw = await res.text();
        let data: {
          error?: string;
          products?: ViatorProductCard[];
          totalCount?: number;
          destinations?: DestinationChip[];
        };
        try {
          data = raw ? (JSON.parse(raw) as typeof data) : {};
        } catch {
          throw new Error("Could not load tours. Try a city chip or search again in a moment.");
        }
        if (!res.ok) throw new Error(data.error || "Could not load tours");
        setProducts(data.products ?? []);
        setTotalCount(data.totalCount ?? 0);
        if (data.destinations?.length) setDestinations(data.destinations);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load tours");
        setProducts([]);
        setTotalCount(0);
      } finally {
        setLoading(false);
        setSearching(false);
      }
    },
    [apiPath],
  );

  useEffect(() => {
    const term = bootSearch.current;
    bootSearch.current = "";
    if (term) {
      void load({ mode: "search", searchTerm: term, destinationId: activeDestination });
      return;
    }
    void load({ mode: "destination", destinationId: activeDestination });
  }, [activeDestination, load]);

  function logTourOpen(product: ViatorProductCard) {
    if (!clickVariant) return;
    const cityLabel = destinations.find((d) => d.id === activeDestination)?.label ?? cityDefault;
    logBenefitClick(clickVariant, {
      target: "viator",
      city: searchTerm.trim() || cityLabel || null,
      productCode: product.productCode,
    });
  }

  function onSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const term = searchTerm.trim();
    if (!term) {
      void load({ mode: "destination", destinationId: activeDestination });
      return;
    }
    void load({ mode: "search", searchTerm: term, destinationId: activeDestination });
  }

  const cityLabel = destinations.find((d) => d.id === activeDestination)?.label;
  const searchingInCity = Boolean(cityLabel && !searchTerm.trim());

  const content = (
    <>
      <form onSubmit={onSearchSubmit} className="mb-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              aria-hidden
            />
            <input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search tours, food walks, shows…"
              className="h-10 w-full rounded-[10px] border border-slate-200 bg-slate-50/80 pl-9 pr-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500/40 focus:bg-white focus:ring-2 focus:ring-blue-100"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-[10px] bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
          >
            {searching ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
            Search
          </button>
          {sectionJumps?.length ? (
            <nav className="flex shrink-0 flex-wrap items-center gap-1 sm:pl-1" aria-label="Benefits sections">
              {sectionJumps.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="inline-flex h-9 items-center rounded-lg px-2.5 text-[13px] font-semibold text-slate-600 no-underline transition hover:bg-slate-100 hover:text-slate-900"
                >
                  {item.label}
                </a>
              ))}
            </nav>
          ) : null}
        </div>
      </form>

      {destinations.length ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Cities">
            {destinations.map((dest) => {
              const active = activeDestination === dest.id && !searchTerm.trim();
              return (
                <button
                  key={dest.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setSearchTerm("");
                    bootSearch.current = "";
                    if (dest.id === activeDestination) {
                      void load({ mode: "destination", destinationId: dest.id });
                      return;
                    }
                    setActiveDestination(dest.id);
                  }}
                  className={`rounded-full px-3 py-1 text-[12px] font-semibold transition ${
                    active
                      ? "bg-blue-600 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                  }`}
                >
                  {dest.label}
                </button>
              );
            })}
          </div>
          {!error && !loading ? (
            <p className="text-[12px] text-slate-500">
              {totalCount > 0
                ? `${totalCount.toLocaleString()}${searchingInCity ? ` in ${cityLabel}` : ""} · ${products.length} shown`
                : "No matches"}
            </p>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      ) : null}

      {!destinations.length && !error && !loading ? (
        <p className="mb-3 text-[12px] text-slate-500">
          {totalCount > 0
            ? `${totalCount.toLocaleString()} experiences · ${products.length} shown`
            : "No experiences matched this search."}
        </p>
      ) : null}

      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <ProductSkeleton key={i} />
          ))}
        </div>
      ) : products.length ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {products.map((product) => (
            <ProductCard key={product.productCode} product={product} onOpen={logTourOpen} />
          ))}
        </div>
      ) : !error ? (
        <p className="py-8 text-center text-sm text-slate-500">Try another city or search term.</p>
      ) : null}
    </>
  );

  if (embedded) return content;

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-8">
      <div className="mb-6 max-w-2xl">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">Tours & activities</p>
        <h3 className="mt-1 text-xl font-semibold text-slate-900">Browse experiences by city</h3>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Member prices from Viator. Open a listing to book.
        </p>
      </div>
      {content}
    </section>
  );
}
