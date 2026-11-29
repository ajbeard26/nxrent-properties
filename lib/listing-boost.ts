import "server-only";

import { prisma } from "@/lib/prisma";

const LISTING_BOOST_DEFAULT_DAYS = 30;
const LISTING_BOOST_DEFAULT_PRICE_CENTS = 2900;

export async function getListingBoostConfig(): Promise<{ days: number; priceCents: number }> {
  const [daysCfg, priceCfg] = await Promise.all([
    prisma.systemConfig.findUnique({ where: { key: "platform.listing_boost.days" } }),
    prisma.systemConfig.findUnique({ where: { key: "platform.listing_boost.price_cents" } }),
  ]);

  const days = Math.max(
    7,
    Math.min(
      90,
      Number(process.env.NXRENT_LISTING_BOOST_DAYS || daysCfg?.value || LISTING_BOOST_DEFAULT_DAYS) ||
        LISTING_BOOST_DEFAULT_DAYS,
    ),
  );
  const priceCents = Math.max(
    100,
    Math.min(
      50000,
      Number(
        process.env.NXRENT_LISTING_BOOST_PRICE_CENTS ||
          priceCfg?.value ||
          LISTING_BOOST_DEFAULT_PRICE_CENTS,
      ) || LISTING_BOOST_DEFAULT_PRICE_CENTS,
    ),
  );
  return { days, priceCents };
}

export function computeFeaturedUntil(from: Date, days: number, existingUntil: Date | null): Date {
  const base =
    existingUntil && existingUntil.getTime() > from.getTime() ? existingUntil : from;
  const next = new Date(base);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

export async function applyListingBoost(ownerId: string, days: number): Promise<Date> {
  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: { featuredUntil: true },
  });
  const featuredUntil = computeFeaturedUntil(new Date(), days, owner?.featuredUntil ?? null);
  await prisma.salonOwner.update({
    where: { id: ownerId },
    data: { featuredUntil },
  });
  return featuredUntil;
}
