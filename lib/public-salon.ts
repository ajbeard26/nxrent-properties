import { prisma } from "@/lib/prisma";
import { canUsePublicLandingPage } from "@/lib/plans";
import { suitePublicPhotoUrl, normalizeSuitePublicPhotoKind } from "@/lib/suite-public-photo";
import {
  buildPublicLocationLines,
  locationMapQuery,
} from "@/lib/location-display";
import {
  getPublicHoursStatus,
  normalizePublicPageHolidays,
  normalizePublicPageHours,
  type PublicHoliday,
  type PublicHoursDayRow,
} from "@/lib/public-salon-hours";

/** URL slug validation — 3–48 lowercase letters, digits, or hyphens. */
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$|^[a-z0-9]{3,48}$/;

export function isValidPublicSalonSlug(slug: string): boolean {
  const s = String(slug || "").trim();
  return SLUG_RE.test(s) && !s.includes("--");
}

// ---------------------------------------------------------------------------
// DTOs
// ---------------------------------------------------------------------------

export type PublicSalonOwnerRow = {
  id: string;
  salonName: string | null;
  name: string | null;
  selectedPlan: string;
  workspaceStanding: string;
  publicPageEnabled: boolean;
  publicPageSlug: string | null;
  publicPageBio: string | null;
  publicPageAmenities: unknown;
  publicPageHours: unknown;
  publicPageHolidays: unknown;
  publicPageShowRenters: boolean;
  waitlistPublicToken: string | null;
  defaultMapLocationId: string | null;
  timeZone: string;
  tourBookingEnabled: boolean;
  /** HTTPS logo URL for receipts; reused for public OG when valid. */
  receiptLogoUrl: string | null;
};

export type PublicSuiteCard = {
  id: string;
  name: string;
  unitKind: string;
  status: "AVAILABLE" | "WAITLIST" | "COMING_SOON";
  price: number | null;
  sqFt: number | null;
  note: string | null;
  availableAt: string | null;
  amenities: string[];
  photos: PublicSuitePhoto[];
  stories: PublicSuitePhotoStory[];
};

type PublicSuitePhoto = {
  id: string;
  url: string;
  alt: string;
  kind: "GENERAL" | "BEFORE" | "AFTER";
  caption: string | null;
};

type PublicSuitePhotoStory = {
  before: PublicSuitePhoto;
  after: PublicSuitePhoto;
};

export type PublicRenterCard = {
  id: string;
  name: string;
  businessName: string | null;
  instagramUrl: string | null;
  facebookUrl: string | null;
  websiteUrl: string | null;
  tiktokUrl: string | null;
};

export type PublicSalonLocationDto = {
  id: string;
  title: string;
  lines: string[];
  mapQuery: string;
  mapsUrl: string;
  city: string | null;
  state: string | null;
  phone: string | null;
  hasStreetAddress: boolean;
  publicSuiteCount: number;
  availableSuiteCount: number;
  detailUrl?: string;
};

export type PublicSalonHoursDto = {
  hasHours: boolean;
  closedToday: boolean;
  openNow: boolean;
  statusLabel: string;
  holidayLabel: string | null;
  todayDisplay: string | null;
  week: PublicHoursDayRow[];
  upcomingHolidays: PublicHoliday[];
  rawHours: ReturnType<typeof normalizePublicPageHours>;
  rawHolidays: PublicHoliday[];
};

export type PublicSalonPageData = {
  displayName: string;
  slug: string;
  bio: string | null;
  amenities: string[];
  hours: PublicSalonHoursDto;
  tourBookingEnabled: boolean;
  location: PublicSalonLocationDto | null;
  locations: PublicSalonLocationDto[];
  suites: PublicSuiteCard[];
  renters: PublicRenterCard[];
  showRenters: boolean;
};

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export async function findSalonOwnerBySlug(slug: string): Promise<PublicSalonOwnerRow | null> {
  const s = String(slug || "").trim().toLowerCase();
  if (!isValidPublicSalonSlug(s)) return null;
  return prisma.salonOwner.findFirst({
    where: { publicPageSlug: s },
    select: {
      id: true,
      salonName: true,
      name: true,
      selectedPlan: true,
      workspaceStanding: true,
      publicPageEnabled: true,
      publicPageSlug: true,
      publicPageBio: true,
      publicPageAmenities: true,
      publicPageHours: true,
      publicPageHolidays: true,
      publicPageShowRenters: true,
      waitlistPublicToken: true,
      defaultMapLocationId: true,
      timeZone: true,
      tourBookingEnabled: true,
      receiptLogoUrl: true,
    },
  });
}

export function publicSalonPageAllowed(owner: Pick<PublicSalonOwnerRow, "selectedPlan" | "workspaceStanding" | "publicPageEnabled">): boolean {
  if (!owner.publicPageEnabled) return false;
  if (owner.workspaceStanding === "SUSPENDED") return false;
  if (!canUsePublicLandingPage(owner.selectedPlan)) return false;
  return true;
}

export function displaySalonName(owner: { salonName: string | null; name: string | null }): string {
  return owner.salonName?.trim() || owner.name?.trim() || "Salon";
}

async function getLocationForOwner(
  ownerId: string,
  defaultMapLocationId: string | null,
): Promise<PublicSalonLocationDto | null> {
  let loc =
    defaultMapLocationId != null
      ? await prisma.location.findFirst({
          where: { id: defaultMapLocationId, ownerId },
          select: {
            id: true,
            name: true,
            address: true,
            city: true,
            state: true,
            zipCode: true,
            phone: true,
            suites: {
              where: { publicListingEnabled: true },
              select: { publicListingStatus: true },
            },
          },
        })
      : null;

  if (!loc) {
    loc = await prisma.location.findFirst({
      where: { ownerId },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        address: true,
        city: true,
        state: true,
        zipCode: true,
        phone: true,
        suites: {
          where: { publicListingEnabled: true },
          select: { publicListingStatus: true },
        },
      },
    });
  }
  if (!loc) return null;

  const name = String(loc.name || "").trim();
  if (!name) return null;

  const lines = buildPublicLocationLines(loc);
  const mapQuery = locationMapQuery(loc, name);

  return {
    id: loc.id,
    title: name,
    lines: lines.length ? lines : [name],
    mapQuery,
    mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`,
    city: loc.city ?? null,
    state: loc.state ?? null,
    phone: loc.phone?.trim() || null,
    hasStreetAddress: Boolean(loc.address?.trim()),
    publicSuiteCount: loc.suites.length,
    availableSuiteCount: loc.suites.filter((suite) => suite.publicListingStatus === "AVAILABLE").length,
  };
}

function locationDto(
  loc: {
    id: string;
    name: string;
    address: string | null;
    city: string | null;
    state: string | null;
    zipCode: string | null;
    phone?: string | null;
    suites?: Array<{ publicListingStatus: string }>;
  },
  slug?: string,
): PublicSalonLocationDto | null {
  const name = String(loc.name || "").trim();
  if (!name) return null;
  const lines = buildPublicLocationLines(loc);
  const mapQuery = locationMapQuery(loc, name);
  const publicSuites = loc.suites ?? [];
  return {
    id: loc.id,
    title: name,
    lines: lines.length ? lines : [name],
    mapQuery,
    mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`,
    city: loc.city ?? null,
    state: loc.state ?? null,
    phone: loc.phone?.trim() || null,
    hasStreetAddress: Boolean(loc.address?.trim()),
    publicSuiteCount: publicSuites.length,
    availableSuiteCount: publicSuites.filter((suite) => suite.publicListingStatus === "AVAILABLE").length,
    detailUrl: slug ? `/salon/${slug}/locations/${loc.id}` : undefined,
  };
}

function safeAmenities(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    .map((x) => x.trim())
    .slice(0, 32);
}

function normalizeStatus(s: string): PublicSuiteCard["status"] {
  if (s === "WAITLIST") return "WAITLIST";
  if (s === "COMING_SOON") return "COMING_SOON";
  return "AVAILABLE";
}

export async function getPublicSalonPageData(owner: PublicSalonOwnerRow): Promise<PublicSalonPageData> {
  const [locationRes, locationsRes, suitesRes, rentersRes] = await Promise.all([
    getLocationForOwner(owner.id, owner.defaultMapLocationId),

    prisma.location.findMany({
      where: { ownerId: owner.id },
      select: {
        id: true,
        name: true,
        address: true,
        city: true,
        state: true,
        zipCode: true,
        phone: true,
        suites: {
          where: { publicListingEnabled: true },
          select: { publicListingStatus: true },
        },
      },
      orderBy: { createdAt: "asc" },
    }),

    // Suites marked for public listing
    prisma.suite.findMany({
      where: {
        location: { ownerId: owner.id },
        publicListingEnabled: true,
      },
      select: {
        id: true,
        name: true,
        unitKind: true,
        publicListingStatus: true,
        publicListingPrice: true,
        publicListingSqFt: true,
        publicListingNote: true,
        publicListingAvailableAt: true,
        publicListingAmenities: true,
        publicPhotos: {
          select: {
            id: true,
            fileName: true,
            kind: true,
            caption: true,
          },
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        },
      },
      orderBy: [{ publicListingStatus: "asc" }, { name: "asc" }],
    }),

    // Active renters with a business name (if owner opted in)
    owner.publicPageShowRenters
      ? prisma.tenant.findMany({
          where: {
            location: { ownerId: owner.id },
            status: "ACTIVE",
            businessName: { not: null },
          },
          select: {
            id: true,
            name: true,
            businessName: true,
            instagramUrl: true,
            facebookUrl: true,
            websiteUrl: true,
            tiktokUrl: true,
          },
          orderBy: { name: "asc" },
          take: 24,
        })
      : Promise.resolve([]),
  ]);

  const suiteCards: PublicSuiteCard[] = suitesRes.map((s) => mapSuiteCard(s));

  const renterCards: PublicRenterCard[] = rentersRes.map((r) => ({
    id: r.id,
    name: r.name,
    businessName: r.businessName ?? null,
    instagramUrl: r.instagramUrl ?? null,
    facebookUrl: r.facebookUrl ?? null,
    websiteUrl: r.websiteUrl ?? null,
    tiktokUrl: r.tiktokUrl ?? null,
  }));

  const hoursStatus = getPublicHoursStatus({
    hours: owner.publicPageHours,
    holidays: owner.publicPageHolidays,
    timeZone: owner.timeZone,
  });

  return {
    displayName: displaySalonName(owner),
    slug: owner.publicPageSlug!,
    bio: owner.publicPageBio?.trim() || null,
    amenities: safeAmenities(owner.publicPageAmenities),
    hours: {
      ...hoursStatus,
      rawHours: normalizePublicPageHours(owner.publicPageHours),
      rawHolidays: normalizePublicPageHolidays(owner.publicPageHolidays),
    },
    tourBookingEnabled: owner.tourBookingEnabled,
    location: locationRes,
    locations: locationsRes.map((loc) => locationDto(loc, owner.publicPageSlug!)).filter((loc): loc is PublicSalonLocationDto => Boolean(loc)),
    suites: suiteCards,
    renters: renterCards,
    showRenters: owner.publicPageShowRenters,
  };
}

function mapSuiteCard(s: {
  id: string;
  name: string;
  unitKind: string;
  publicListingStatus: string;
  publicListingPrice: number | null;
  publicListingSqFt: number | null;
  publicListingNote: string | null;
  publicListingAvailableAt: Date | null;
  publicListingAmenities: unknown;
  publicPhotos: Array<{ id: string; fileName: string; kind: string; caption: string | null }>;
}): PublicSuiteCard {
  const photos: PublicSuitePhoto[] = s.publicPhotos.map((photo) => {
    const kind = normalizeSuitePublicPhotoKind(photo.kind);
    const caption = photo.caption?.trim() || null;
    return {
      id: photo.id,
      url: suitePublicPhotoUrl(photo.id),
      alt: caption || `${s.name} photo`,
      kind,
      caption,
    };
  });
  const befores = photos.filter((p) => p.kind === "BEFORE");
  const afters = photos.filter((p) => p.kind === "AFTER");
  const stories: PublicSuitePhotoStory[] = [];
  const pairCount = Math.min(befores.length, afters.length);
  for (let i = 0; i < pairCount; i++) {
    stories.push({ before: befores[i], after: afters[i] });
  }
  return {
    id: s.id,
    name: s.name,
    unitKind: s.unitKind,
    status: normalizeStatus(s.publicListingStatus),
    price: s.publicListingPrice ?? null,
    sqFt: s.publicListingSqFt ?? null,
    note: s.publicListingNote ?? null,
    availableAt: s.publicListingAvailableAt?.toISOString() ?? null,
    amenities: safeAmenities(s.publicListingAmenities),
    photos,
    stories,
  };
}

export async function getPublicSalonLocationPageData(owner: PublicSalonOwnerRow, locationId: string) {
  const loc = await prisma.location.findFirst({
    where: { id: locationId, ownerId: owner.id },
    select: {
      id: true,
      name: true,
      address: true,
      city: true,
      state: true,
      zipCode: true,
      phone: true,
      suites: {
        where: { publicListingEnabled: true },
        select: { publicListingStatus: true },
      },
    },
  });
  const location = loc ? locationDto(loc, owner.publicPageSlug!) : null;
  if (!location) return null;

  const suites = await prisma.suite.findMany({
    where: {
      locationId: loc!.id,
      publicListingEnabled: true,
    },
    select: {
      id: true,
      name: true,
      unitKind: true,
      publicListingStatus: true,
      publicListingPrice: true,
      publicListingSqFt: true,
      publicListingNote: true,
      publicListingAvailableAt: true,
      publicListingAmenities: true,
      publicPhotos: {
        select: { id: true, fileName: true, kind: true, caption: true },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      },
    },
    orderBy: [{ publicListingStatus: "asc" }, { name: "asc" }],
  });

  return {
    displayName: displaySalonName(owner),
    slug: owner.publicPageSlug!,
    bio: owner.publicPageBio?.trim() || null,
    location,
    suites: suites.map((s) => mapSuiteCard(s)),
  };
}
