import "server-only";

import { prisma } from "@/lib/prisma";
import { computeFeaturedUntil } from "@/lib/listing-boost";

const SUITE_SPOTLIGHT_DEFAULT_DAYS = 14;
const SUITE_SPOTLIGHT_DEFAULT_PRICE_CENTS = 1900;

export async function getSuiteSpotlightConfig(): Promise<{ days: number; priceCents: number }> {
  const [daysCfg, priceCfg] = await Promise.all([
    prisma.systemConfig.findUnique({ where: { key: "platform.suite_spotlight.days" } }),
    prisma.systemConfig.findUnique({ where: { key: "platform.suite_spotlight.price_cents" } }),
  ]);

  const days = Math.max(
    7,
    Math.min(
      30,
      Number(
        process.env.NXRENT_SUITE_SPOTLIGHT_DAYS ||
          daysCfg?.value ||
          SUITE_SPOTLIGHT_DEFAULT_DAYS,
      ) || SUITE_SPOTLIGHT_DEFAULT_DAYS,
    ),
  );
  const priceCents = Math.max(
    100,
    Math.min(
      50000,
      Number(
        process.env.NXRENT_SUITE_SPOTLIGHT_PRICE_CENTS ||
          priceCfg?.value ||
          SUITE_SPOTLIGHT_DEFAULT_PRICE_CENTS,
      ) || SUITE_SPOTLIGHT_DEFAULT_PRICE_CENTS,
    ),
  );
  return { days, priceCents };
}

export async function applySuiteSpotlight(suiteId: string, days: number): Promise<Date> {
  const suite = await prisma.suite.findUnique({
    where: { id: suiteId },
    select: { spotlightUntil: true },
  });
  const spotlightUntil = computeFeaturedUntil(new Date(), days, suite?.spotlightUntil ?? null);
  await prisma.suite.update({
    where: { id: suiteId },
    data: { spotlightUntil },
  });
  return spotlightUntil;
}

const OCCUPIED_TENANT_STATUSES = ["ACTIVE", "PAST_DUE"] as ["ACTIVE", "PAST_DUE"];

/** Vacant = publicly listed AVAILABLE and no ACTIVE/PAST_DUE renter on the suite. */
function vacantPublicSuiteWhere() {
  return {
    publicListingEnabled: true,
    publicListingStatus: "AVAILABLE",
    tenants: { none: { status: { in: OCCUPIED_TENANT_STATUSES } } },
  };
}

export async function listOwnerSpotlightEligibleSuites(ownerId: string) {
  const now = new Date();
  const suites = await prisma.suite.findMany({
    where: {
      location: { ownerId },
      OR: [
        vacantPublicSuiteWhere(),
        { spotlightUntil: { gt: now } },
      ],
    },
    orderBy: [{ location: { name: "asc" } }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      spotlightUntil: true,
      publicListingPrice: true,
      publicListingEnabled: true,
      publicListingStatus: true,
      location: { select: { id: true, name: true, city: true, state: true } },
      tenants: {
        where: { status: { in: OCCUPIED_TENANT_STATUSES } },
        select: { id: true },
        take: 1,
      },
    },
  });
  return suites.map((suite) => {
    const vacant = suite.tenants.length === 0;
    return {
      id: suite.id,
      name: suite.name,
      locationId: suite.location.id,
      locationName: suite.location.name,
      cityLine: [suite.location.city, suite.location.state].filter(Boolean).join(", ") || null,
      price: suite.publicListingPrice,
      listed: suite.publicListingEnabled && suite.publicListingStatus === "AVAILABLE",
      vacant,
      eligible: suite.publicListingEnabled && suite.publicListingStatus === "AVAILABLE" && vacant,
      spotlightUntil: suite.spotlightUntil?.toISOString() ?? null,
      spotlightActive: Boolean(suite.spotlightUntil && suite.spotlightUntil.getTime() > now.getTime()),
    };
  });
}
