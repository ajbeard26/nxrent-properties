import "server-only";
import { prisma } from "@/lib/prisma";

const PAGE_KEY_SALON = "salon";

function utcDay(d = new Date()): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** Rate-limited daily view increment for a public salon page. */
export async function incrementSalonPublicPageView(ownerId: string, pageKey = PAGE_KEY_SALON) {
  const day = utcDay();
  await prisma.salonPublicPageDailyStat.upsert({
    where: {
      ownerId_pageKey_day: { ownerId, pageKey, day },
    },
    create: { ownerId, pageKey, day, views: 1 },
    update: { views: { increment: 1 } },
  });
}

export type SalonListingPerformance = {
  viewsLast7Days: number;
  viewsLast30Days: number;
  inquiriesLast30Days: number;
  toursScheduled: number;
  applicationsInReview: number;
  converted: number;
};

export async function getSalonListingPerformance(ownerId: string): Promise<SalonListingPerformance> {
  const now = new Date();
  const day7 = utcDay(new Date(now.getTime() - 7 * 86_400_000));
  const day30 = utcDay(new Date(now.getTime() - 30 * 86_400_000));

  const [views7, views30, waitlistAgg] = await Promise.all([
    prisma.salonPublicPageDailyStat.aggregate({
      where: { ownerId, pageKey: PAGE_KEY_SALON, day: { gte: day7 } },
      _sum: { views: true },
    }),
    prisma.salonPublicPageDailyStat.aggregate({
      where: { ownerId, pageKey: PAGE_KEY_SALON, day: { gte: day30 } },
      _sum: { views: true },
    }),
    prisma.waitlistEntry.groupBy({
      by: ["status"],
      where: {
        ownerId,
        leadSource: { in: ["SALON_PAGE", "WAITLIST_LINK"] },
        createdAt: { gte: new Date(now.getTime() - 30 * 86_400_000) },
      },
      _count: { _all: true },
    }),
  ]);

  const [toursScheduled, applicationsInReview, converted] = await Promise.all([
    prisma.waitlistEntry.count({
      where: {
        ownerId,
        leadSource: { in: ["SALON_PAGE", "WAITLIST_LINK"] },
        OR: [{ tourAt: { not: null } }, { tourBookedByProspectAt: { not: null } }],
      },
    }),
    prisma.waitlistEntry.count({
      where: {
        ownerId,
        leadSource: { in: ["SALON_PAGE", "WAITLIST_LINK"] },
        applicationStage: { in: ["NEW", "REVIEWING", "TOUR"] },
      },
    }),
    prisma.waitlistEntry.count({
      where: {
        ownerId,
        leadSource: { in: ["SALON_PAGE", "WAITLIST_LINK"] },
        convertedTenantId: { not: null },
      },
    }),
  ]);

  const inquiriesLast30Days = waitlistAgg.reduce((sum, row) => sum + row._count._all, 0);

  return {
    viewsLast7Days: views7._sum.views ?? 0,
    viewsLast30Days: views30._sum.views ?? 0,
    inquiriesLast30Days,
    toursScheduled,
    applicationsInReview,
    converted,
  };
}
