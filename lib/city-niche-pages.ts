import { getIndustryPage, INDUSTRY_PAGES, type IndustryPage } from "@/lib/industry-pages";
import { getPublicCityPage, type PublicCityPage } from "@/lib/public-city-pages";

const NICHE_WORKSPACE_HINTS: Record<string, string[]> = {
  "salon-suites": ["salon", "suite", "beauty"],
  barbershops: ["barber", "barbershop", "chair"],
  "nail-lash-studios": ["nail", "lash", "brow"],
  "spa-wellness-rooms": ["spa", "wellness", "massage", "medspa"],
  "tattoo-studios": ["tattoo", "ink", "pierc"],
  "shared-beauty-workspaces": ["shared", "cowork", "beauty", "studio"],
};

export function listIndustryNicheSlugs(): string[] {
  return INDUSTRY_PAGES.map((p) => p.slug);
}

function nicheMatchesSalon(
  niche: IndustryPage,
  salon: { name: string; bio: string | null },
): boolean {
  const hay = `${salon.name} ${salon.bio || ""}`.toLowerCase();
  const hints = [
    ...(NICHE_WORKSPACE_HINTS[niche.slug] || []),
    niche.shortName.toLowerCase(),
    ...niche.keywords.map((k) => k.toLowerCase()),
  ];
  return hints.some((hint) => hint.length >= 3 && hay.includes(hint));
}

export type CityNichePage = {
  city: PublicCityPage;
  niche: IndustryPage;
  salons: PublicCityPage["salons"];
  spotlights: PublicCityPage["spotlights"];
  filtered: boolean;
  registerHref: string;
  trialHref: string;
};

export async function getCityNichePage(
  citySlug: string,
  nicheSlug: string,
): Promise<CityNichePage | null> {
  const niche = getIndustryPage(nicheSlug);
  if (!niche) return null;
  const city = await getPublicCityPage(citySlug);
  if (!city) return null;

  const matched = city.salons.filter((s) => nicheMatchesSalon(niche, s));
  const salons = matched.length > 0 ? matched : city.salons;
  const matchedSpotlights = city.spotlights.filter((s) =>
    nicheMatchesSalon(niche, {
      name: `${s.salonName} ${s.suiteName}`,
      bio: s.note,
    }),
  );
  const spotlights = matchedSpotlights.length > 0 ? matchedSpotlights : city.spotlights;
  const utm = `utm_source=city_niche&utm_campaign=city_niche&utm_content=${encodeURIComponent(`${city.slug}_${niche.slug}`)}`;

  return {
    city,
    niche,
    salons,
    spotlights,
    filtered: matched.length > 0,
    registerHref: `/register?${utm}`,
    trialHref: `/pricing?${utm}`,
  };
}
