import "server-only";

import { prisma } from "@/lib/prisma";

type BenefitsCityContext = {
  city: string | null;
  timeZone: string;
  ownerId: string | null;
};

function cleanCity(value: string | null | undefined) {
  const city = value?.trim() ?? "";
  return city ? city.slice(0, 80) : null;
}

export async function benefitsCityForOwner(ownerId: string): Promise<BenefitsCityContext> {
  const [owner, location] = await Promise.all([
    prisma.salonOwner.findUnique({
      where: { id: ownerId },
      select: { timeZone: true },
    }),
    prisma.location.findFirst({
      where: { ownerId, city: { not: "" } },
      orderBy: { createdAt: "asc" },
      select: { city: true },
    }),
  ]);
  return {
    city: cleanCity(location?.city),
    timeZone: owner?.timeZone?.trim() || "America/New_York",
    ownerId,
  };
}

export async function benefitsCityForTenant(tenantId: string): Promise<BenefitsCityContext> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      location: {
        select: {
          city: true,
          ownerId: true,
          owner: { select: { timeZone: true } },
        },
      },
    },
  });
  return {
    city: cleanCity(tenant?.location?.city),
    timeZone: tenant?.location?.owner?.timeZone?.trim() || "America/New_York",
    ownerId: tenant?.location?.ownerId ?? null,
  };
}
