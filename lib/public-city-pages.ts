import { prisma } from "@/lib/prisma";
import { canUseWaitlist } from "@/lib/plans";
import {
  displaySalonName,
  publicSalonPageAllowed,
  type PublicSalonOwnerRow,
} from "@/lib/public-salon";
import { formatLocationCityLine } from "@/lib/location-display";

const LIVE_PUBLIC_OWNER_WHERE = {
  publicPageEnabled: true,
  publicPageSlug: { not: null },
  workspaceStanding: { not: "SUSPENDED" },
  closureRequestedAt: null,
} as const;

type PublicCityDirectoryRow = {
  slug: string;
  city: string;
  state: string | null;
  salonCount: number;
};

type PublicCitySalonCard = {
  slug: string;
  name: string;
  cityLine: string;
  bio: string | null;
  listedSuites: number;
  waitlistHref: string | null;
  featured: boolean;
  hasSpotlightSuite?: boolean;
};

export type PublicCitySpotlightCard = {
  suiteId: string;
  suiteName: string;
  salonSlug: string;
  salonName: string;
  cityLine: string;
  price: number | null;
  note: string | null;
  sqFt: number | null;
  waitlistHref: string | null;
  salonHref: string;
};

export type PublicCityPage = {
  slug: string;
  city: string;
  state: string | null;
  heading: string;
  salons: PublicCitySalonCard[];
  spotlights: PublicCitySpotlightCard[];
};

function slugPart(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

function titleCaseCity(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

function normalizeState(raw: string | null | undefined): string | null {
  const s = raw?.trim();
  if (!s) return null;
  if (/^[A-Za-z]{2}$/.test(s)) return s.toUpperCase();
  return titleCaseCity(s);
}

function publicCitySlug(city: string, state: string | null): string | null {
  const cityPart = slugPart(city);
  if (cityPart.length < 2) return null;
  const st = normalizeState(state);
  const statePart = st ? slugPart(st) : "";
  if (statePart && statePart !== cityPart) return `${cityPart}-${statePart}`;
  return cityPart;
}

function publicCityHeading(city: string, state: string | null): string {
  const c = titleCaseCity(city);
  const st = normalizeState(state);
  return st ? `${c}, ${st}` : c;
}

type LocationOwnerRow = Pick<
  PublicSalonOwnerRow,
  | "id"
  | "salonName"
  | "name"
  | "selectedPlan"
  | "workspaceStanding"
  | "publicPageEnabled"
  | "publicPageSlug"
  | "publicPageBio"
  | "waitlistPublicToken"
> & { featuredUntil?: Date | null };

type LocationSeed = {
  id: string;
  city: string | null;
  state: string | null;
  zipCode: string | null;
  owner: LocationOwnerRow;
};

async function loadPublicLocations(): Promise<LocationSeed[]> {
  const rows = await prisma.location.findMany({
    where: {
      city: { not: null },
      owner: LIVE_PUBLIC_OWNER_WHERE,
    },
    select: {
      id: true,
      city: true,
      state: true,
      zipCode: true,
      owner: {
        select: {
          id: true,
          salonName: true,
          name: true,
          selectedPlan: true,
          workspaceStanding: true,
          publicPageEnabled: true,
          publicPageSlug: true,
          publicPageBio: true,
          waitlistPublicToken: true,
          featuredUntil: true,
        },
      },
    },
  });
  return rows.filter(
    (row) => row.city?.trim() && publicSalonPageAllowed(row.owner) && row.owner.publicPageSlug,
  );
}

export async function listPublicCityDirectory(): Promise<PublicCityDirectoryRow[]> {
  const locations = await loadPublicLocations();
  const bySlug = new Map<string, PublicCityDirectoryRow & { owners: Set<string> }>();
  for (const loc of locations) {
    const city = loc.city?.trim();
    if (!city) continue;
    const slug = publicCitySlug(city, loc.state);
    if (!slug) continue;
    const existing = bySlug.get(slug);
    if (existing) {
      existing.owners.add(loc.owner.id);
      existing.salonCount = existing.owners.size;
      continue;
    }
    bySlug.set(slug, {
      slug,
      city: titleCaseCity(city),
      state: normalizeState(loc.state),
      salonCount: 1,
      owners: new Set([loc.owner.id]),
    });
  }
  return [...bySlug.values()]
    .map(({ owners: _owners, ...row }) => row)
    .sort((a, b) => a.city.localeCompare(b.city) || (a.state || "").localeCompare(b.state || ""));
}

export async function listIndexablePublicSalonSlugs(): Promise<string[]> {
  const owners = await prisma.salonOwner.findMany({
    where: LIVE_PUBLIC_OWNER_WHERE,
    select: {
      selectedPlan: true,
      workspaceStanding: true,
      publicPageEnabled: true,
      publicPageSlug: true,
    },
  });
  return owners
    .filter((o) => publicSalonPageAllowed(o) && o.publicPageSlug)
    .map((o) => o.publicPageSlug as string)
    .sort();
}

export async function listIndexablePublicLocationPaths(): Promise<
  { salonSlug: string; locationId: string }[]
> {
  const locations = await loadPublicLocations();
  return locations
    .filter((location) => location.owner.publicPageSlug)
    .map((location) => ({
      salonSlug: location.owner.publicPageSlug as string,
      locationId: location.id,
    }))
    .sort(
      (a, b) =>
        a.salonSlug.localeCompare(b.salonSlug) || a.locationId.localeCompare(b.locationId),
    );
}

export async function getPublicCityPage(slug: string): Promise<PublicCityPage | null> {
  const want = slugPart(slug);
  if (want.length < 2) return null;
  const locations = await loadPublicLocations();
  const matches = locations.filter((loc) => publicCitySlug(loc.city || "", loc.state) === want);
  if (!matches.length) return null;

  const headingCity = matches[0]!.city!.trim();
  const headingState = matches[0]!.state;
  const matchLocationIds = matches.map((m) => m.id);
  const suiteCounts = await prisma.suite.groupBy({
    by: ["locationId"],
    where: {
      publicListingEnabled: true,
      locationId: { in: matchLocationIds },
    },
    _count: { _all: true },
  });
  const suitesByLocation = new Map(suiteCounts.map((row) => [row.locationId, row._count._all]));
  const listedByOwner = new Map<string, number>();
  for (const loc of matches) {
    const n = suitesByLocation.get(loc.id) ?? 0;
    listedByOwner.set(loc.owner.id, (listedByOwner.get(loc.owner.id) ?? 0) + n);
  }

  const now = Date.now();
  const nowDate = new Date(now);
  const spotlightSuites = await prisma.suite.findMany({
    where: {
      locationId: { in: matchLocationIds },
      publicListingEnabled: true,
      publicListingStatus: "AVAILABLE",
      spotlightUntil: { gt: nowDate },
      tenants: { none: { status: { in: ["ACTIVE", "PAST_DUE"] } } },
      location: { owner: LIVE_PUBLIC_OWNER_WHERE },
    },
    orderBy: [{ spotlightUntil: "desc" }, { name: "asc" }],
    take: 24,
    select: {
      id: true,
      name: true,
      publicListingPrice: true,
      publicListingNote: true,
      publicListingSqFt: true,
      location: {
        select: {
          city: true,
          state: true,
          zipCode: true,
          owner: {
            select: {
              publicPageSlug: true,
              salonName: true,
              name: true,
              waitlistPublicToken: true,
              selectedPlan: true,
            },
          },
        },
      },
    },
  });

  const spotlightSalonSlugs = new Set<string>();
  const spotlights: PublicCitySpotlightCard[] = [];
  for (const suite of spotlightSuites) {
    const salonSlug = suite.location.owner.publicPageSlug;
    if (!salonSlug) continue;
    spotlightSalonSlugs.add(salonSlug);
    const waitlistOk =
      Boolean(suite.location.owner.waitlistPublicToken) &&
      canUseWaitlist(suite.location.owner.selectedPlan);
    spotlights.push({
      suiteId: suite.id,
      suiteName: suite.name,
      salonSlug,
      salonName: displaySalonName(suite.location.owner),
      cityLine:
        formatLocationCityLine({
          city: suite.location.city,
          state: suite.location.state,
          zipCode: suite.location.zipCode,
        }) || publicCityHeading(headingCity, headingState),
      price: suite.publicListingPrice,
      note: suite.publicListingNote?.trim() || null,
      sqFt: suite.publicListingSqFt,
      waitlistHref: waitlistOk
        ? `/join-waitlist/${suite.location.owner.waitlistPublicToken}`
        : null,
      salonHref: `/salon/${salonSlug}`,
    });
  }

  const seen = new Set<string>();
  const salons: PublicCitySalonCard[] = [];
  for (const loc of matches) {
    const salonSlug = loc.owner.publicPageSlug;
    if (!salonSlug || seen.has(salonSlug)) continue;
    seen.add(salonSlug);
    const waitlistOk = Boolean(loc.owner.waitlistPublicToken) && canUseWaitlist(loc.owner.selectedPlan);
    const featuredUntil = loc.owner.featuredUntil ? new Date(loc.owner.featuredUntil).getTime() : 0;
    salons.push({
      slug: salonSlug,
      name: displaySalonName(loc.owner),
      cityLine:
        formatLocationCityLine({
          city: loc.city,
          state: loc.state,
          zipCode: loc.zipCode,
        }) || publicCityHeading(headingCity, headingState),
      bio: loc.owner.publicPageBio?.trim() || null,
      listedSuites: listedByOwner.get(loc.owner.id) ?? 0,
      waitlistHref: waitlistOk ? `/join-waitlist/${loc.owner.waitlistPublicToken}` : null,
      featured: featuredUntil > now,
      hasSpotlightSuite: spotlightSalonSlugs.has(salonSlug),
    });
  }
  salons.sort((a, b) => {
    if (a.hasSpotlightSuite !== b.hasSpotlightSuite) return a.hasSpotlightSuite ? -1 : 1;
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return {
    slug: want,
    city: titleCaseCity(headingCity),
    state: normalizeState(headingState),
    heading: publicCityHeading(headingCity, headingState),
    salons,
    spotlights,
  };
}
