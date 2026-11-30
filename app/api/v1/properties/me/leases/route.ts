import { prisma } from "@/lib/prisma";
import { getPropertyLeaseBalanceCents } from "@/lib/properties-ledger";
import {
  privateNoStoreJson,
  rateLimitPropertyTenantApi,
  requirePropertyTenantAuth,
} from "@/lib/properties-tenant-api";

export async function GET(req: Request) {
  const limited = await rateLimitPropertyTenantApi(req, "me-leases", { perIp: 120, windowMs: 60_000 });
  if (limited) return limited;

  const auth = await requirePropertyTenantAuth(req);
  if ("error" in auth) return auth.error;

  const parties = await prisma.propertyLeaseTenant.findMany({
    where: {
      tenantId: auth.tenant.tenantId,
      lease: { ownerId: auth.ownerId, archivedAt: null },
    },
    select: {
      isPrimary: true,
      lease: {
        select: {
          id: true,
          status: true,
          startDate: true,
          endDate: true,
          agreedRentCents: true,
          dueDay: true,
          property: {
            select: {
              id: true,
              name: true,
              addressLine1: true,
              addressLine2: true,
              city: true,
              state: true,
              postalCode: true,
            },
          },
          unit: {
            select: {
              id: true,
              name: true,
              type: true,
              floorLabel: true,
              bedrooms: true,
              bathrooms: true,
              squareFeet: true,
              whatsIncluded: true,
              description: true,
            },
          },
        },
      },
    },
  });

  const leases = [];
  for (const party of parties) {
    const balanceCents = await getPropertyLeaseBalanceCents({
      ownerId: auth.ownerId,
      leaseId: party.lease.id,
    });
    leases.push({
      id: party.lease.id,
      status: party.lease.status,
      startDate: party.lease.startDate.toISOString().slice(0, 10),
      endDate: party.lease.endDate?.toISOString().slice(0, 10) ?? null,
      agreedRentCents: party.lease.agreedRentCents,
      dueDay: party.lease.dueDay,
      balanceCents,
      isPrimary: party.isPrimary,
      property: party.lease.property,
      unit: party.lease.unit,
    });
  }

  return privateNoStoreJson({ leases });
}
