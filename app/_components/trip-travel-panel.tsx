"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Car, Hotel, Loader2, Plane, Train, Ticket } from "lucide-react";
import { logBenefitClick } from "@/lib/benefits-click-client";
import {
  buildTripCarsUrl,
  buildTripFlightsUrl,
  buildTripHomeUrl,
  buildTripHotelsUrl,
  buildTripToursUrl,
  buildTripTrainsUrl,
  defaultTripAffiliateConfig,
  type TripAffiliateConfig,
  type TripSearchTab,
} from "@/lib/trip-shared";

type TripTravelPanelProps = {
  configApiPath: string;
  embedded?: boolean;
  defaultCity?: string | null;
  clickVariant?: "owner" | "renter";
};

const TABS: { id: TripSearchTab; label: string; detail: string; icon: typeof Hotel }[] = [
  { id: "hotels", label: "Hotels", detail: "Member rates near the salon.", icon: Hotel },
  { id: "flights", label: "Flights", detail: "Compare fares on Trip.com.", icon: Plane },
  { id: "trains", label: "Trains", detail: "Rail between cities.", icon: Train },
  { id: "cars", label: "Cars", detail: "Airport and city pick-up.", icon: Car },
  { id: "tours", label: "Tours", detail: "More experiences on Trip.com.", icon: Ticket },
];

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

const TRIP_SCRIPT_SRC_PATTERN =
  /^https:\/\/([a-z0-9-]+\.)*((trip\.com)|(tripcdn\.com))(\/|$)/i;

function sanitizeTripEmbedMarkup(root: DocumentFragment) {
  const nodes = root.querySelectorAll<HTMLElement>("*");
  for (const node of nodes) {
    for (const attr of Array.from(node.attributes)) {
      const name = attr.name.toLowerCase();
      const value = attr.value.trim();
      if (
        name.startsWith("on") ||
        value.toLowerCase().startsWith("javascript:") ||
        name === "srcdoc"
      ) {
        node.removeAttribute(attr.name);
      }
    }

    if (node instanceof HTMLIFrameElement) {
      const src = node.getAttribute("src")?.trim() ?? "";
      if (!TRIP_SCRIPT_SRC_PATTERN.test(src)) {
        node.remove();
      }
    }
  }
}

function TripEmbedWidget({ html }: { html: string }) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    host.replaceChildren();

    const markup = html.replace(/<script\b[\s\S]*?<\/script>/gi, "");
    const template = document.createElement("template");
    template.innerHTML = markup;
    sanitizeTripEmbedMarkup(template.content);
    host.append(...template.content.childNodes);

    const scriptTags = html.match(/<script\b[\s\S]*?<\/script>/gi) ?? [];
    for (const tag of scriptTags) {
      const srcMatch = tag.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
      const src = srcMatch?.[1]?.trim() ?? "";
      if (!src || !TRIP_SCRIPT_SRC_PATTERN.test(src)) continue;
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      host.appendChild(script);
    }
  }, [html]);

  return <div ref={hostRef} className="trip-affiliate-embed min-h-[280px] w-full overflow-hidden rounded-xl" />;
}

export function TripTravelPanel({
  configApiPath,
  embedded = false,
  defaultCity,
  clickVariant,
}: TripTravelPanelProps) {
  const salonCity = defaultCity?.trim() ?? "";
  const [config, setConfig] = useState<TripAffiliateConfig>(defaultTripAffiliateConfig());
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [activeTab, setActiveTab] = useState<TripSearchTab>("hotels");
  const [error, setError] = useState("");

  const [destination, setDestination] = useState(salonCity);
  const [checkIn, setCheckIn] = useState(todayIso());
  const [checkOut, setCheckOut] = useState(addDaysIso(3));
  const [fromCity, setFromCity] = useState("");
  const [toCity, setToCity] = useState(salonCity);
  const [departDate, setDepartDate] = useState(todayIso());
  const [returnDate, setReturnDate] = useState("");
  const [pickupLocation, setPickupLocation] = useState(salonCity);
  const [pickupDate, setPickupDate] = useState(todayIso());

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(configApiPath, { cache: "no-store" });
        const raw = await res.text();
        let data: Partial<TripAffiliateConfig> = {};
        try {
          data = raw ? (JSON.parse(raw) as Partial<TripAffiliateConfig>) : {};
        } catch {
          if (!cancelled) setError("Could not load Trip.com settings.");
          return;
        }
        if (!res.ok) {
          if (!cancelled) setError(typeof data === "object" && "error" in data ? String((data as { error?: string }).error) : "Could not load Trip.com settings.");
          return;
        }
        if (!cancelled) {
          setConfig({
            allianceId: data.allianceId?.trim() || defaultTripAffiliateConfig().allianceId,
            siteId: data.siteId?.trim() || defaultTripAffiliateConfig().siteId,
            tripSub1: data.tripSub1?.trim() || defaultTripAffiliateConfig().tripSub1,
            embedHtml: typeof data.embedHtml === "string" && data.embedHtml.trim() ? data.embedHtml : null,
          });
        }
      } catch {
        if (!cancelled) setError("Could not load Trip.com settings.");
      } finally {
        if (!cancelled) setLoadingConfig(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [configApiPath]);

  function openTrip(url: string, city: string) {
    if (clickVariant) {
      logBenefitClick(clickVariant, { target: "trip", tab: activeTab, city: city.trim() || salonCity || null });
    }
    window.open(url, "_blank", "noopener,noreferrer");
  }

  function onSearch(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      if (activeTab === "hotels") {
        if (!destination.trim()) {
          setError("Enter a destination city.");
          return;
        }
        openTrip(buildTripHotelsUrl({ destination, checkIn, checkOut }, config), destination);
        return;
      }
      if (activeTab === "flights") {
        if (!fromCity.trim() || !toCity.trim()) {
          setError("Enter departure and arrival cities or airport codes.");
          return;
        }
        openTrip(
          buildTripFlightsUrl(
            { from: fromCity, to: toCity, departDate, returnDate: returnDate || undefined },
            config,
          ),
          toCity,
        );
        return;
      }
      if (activeTab === "trains") {
        if (!fromCity.trim() || !toCity.trim()) {
          setError("Enter departure and arrival stations or cities.");
          return;
        }
        openTrip(buildTripTrainsUrl({ from: fromCity, to: toCity, departDate }, config), toCity);
        return;
      }
      if (activeTab === "cars") {
        if (!pickupLocation.trim()) {
          setError("Enter a pick-up location.");
          return;
        }
        openTrip(buildTripCarsUrl({ location: pickupLocation, pickupDate }, config), pickupLocation);
        return;
      }
      openTrip(buildTripToursUrl({ destination: destination || salonCity || undefined }, config), destination || salonCity);
    } catch {
      setError("Could not start your Trip.com search.");
    }
  }

  const inputCls =
    "h-10 w-full rounded-[10px] border border-slate-200 bg-slate-50/80 px-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500/40 focus:bg-white focus:ring-2 focus:ring-blue-100";

  const body = loadingConfig ? (
    <div className="flex items-center gap-2 py-8 text-sm text-slate-500">
      <Loader2 size={16} className="animate-spin" aria-hidden />
      Loading Trip.com search…
    </div>
  ) : config.embedHtml ? (
    <TripEmbedWidget html={config.embedHtml} />
  ) : (
    <>
      <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setActiveTab(tab.id);
                setError("");
              }}
              className={`group flex h-full flex-col overflow-hidden rounded-[12px] border bg-white text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition ${
                active ? "border-blue-600" : "border-slate-200/80 hover:border-blue-200"
              }`}
            >
              <span
                className={`flex aspect-[16/10] items-center justify-center ${
                  active ? "bg-blue-50 text-blue-600" : "bg-slate-100 text-slate-500"
                }`}
              >
                <Icon size={28} strokeWidth={1.6} aria-hidden />
              </span>
              <span className="flex flex-1 flex-col px-3.5 pb-3.5 pt-3">
                <span className="text-[13px] font-semibold text-slate-900 group-hover:text-blue-700">{tab.label}</span>
                <span className="mt-1 text-[12px] leading-snug text-slate-500">{tab.detail}</span>
                <span className="mt-auto inline-flex items-center gap-0.5 pt-3 text-[12px] font-semibold text-blue-600">
                  Search
                  <ArrowUpRight size={13} aria-hidden />
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <form onSubmit={onSearch} className="space-y-4 rounded-[12px] border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            {activeTab === "hotels" ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block sm:col-span-2">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-600">Destination</span>
                  <input
                    value={destination}
                    onChange={(e) => setDestination(e.target.value)}
                    placeholder="Las Vegas, Miami, New York…"
                    className={inputCls}
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-600">Check-in</span>
                  <input type="date" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} className={inputCls} />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-600">Check-out</span>
                  <input type="date" value={checkOut} onChange={(e) => setCheckOut(e.target.value)} className={inputCls} />
                </label>
              </div>
            ) : null}

            {activeTab === "flights" || activeTab === "trains" ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-600">From</span>
                  <input
                    value={fromCity}
                    onChange={(e) => setFromCity(e.target.value)}
                    placeholder="City or airport code"
                    className={inputCls}
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-600">To</span>
                  <input
                    value={toCity}
                    onChange={(e) => setToCity(e.target.value)}
                    placeholder="City or airport code"
                    className={inputCls}
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-600">Depart</span>
                  <input
                    type="date"
                    value={departDate}
                    onChange={(e) => setDepartDate(e.target.value)}
                    className={inputCls}
                  />
                </label>
                {activeTab === "flights" ? (
                  <label className="block">
                    <span className="mb-1.5 block text-xs font-semibold text-slate-600">Return (optional)</span>
                    <input
                      type="date"
                      value={returnDate}
                      onChange={(e) => setReturnDate(e.target.value)}
                      className={inputCls}
                    />
                  </label>
                ) : null}
              </div>
            ) : null}

            {activeTab === "cars" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-600">Pick-up location</span>
                  <input
                    value={pickupLocation}
                    onChange={(e) => setPickupLocation(e.target.value)}
                    placeholder="Airport or city"
                    className={inputCls}
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-600">Pick-up date</span>
                  <input
                    type="date"
                    value={pickupDate}
                    onChange={(e) => setPickupDate(e.target.value)}
                    className={inputCls}
                  />
                </label>
              </div>
            ) : null}

            {activeTab === "tours" ? (
              <label className="block max-w-xl">
                <span className="mb-1.5 block text-xs font-semibold text-slate-600">Destination (optional)</span>
                <input
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  placeholder="City or region"
                  className={inputCls}
                />
              </label>
            ) : null}

            {error ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>
            ) : null}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-[10px] bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700"
              >
                Search on Trip.com
                <ArrowUpRight size={15} aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => openTrip(buildTripHomeUrl(config), destination || salonCity)}
                className="text-sm font-medium text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline"
              >
                Browse all travel deals
              </button>
            </div>
          </form>
        </>
  );

  if (embedded) return body;

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-8">
      <div className="mb-6 max-w-2xl">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">Trip.com travel</p>
        <h3 className="mt-1 text-xl font-semibold text-slate-900">Search hotels, flights, and more</h3>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Search Trip.com with member affiliate pricing.
        </p>
      </div>
      {body}
    </section>
  );
}
