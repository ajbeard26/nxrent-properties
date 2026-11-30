import { prisma } from "@/lib/prisma";
import { getPropertyLeaseBalanceCents } from "@/lib/properties-ledger";
import { tenantHasLeaseAccess } from "@/lib/properties-tenant-auth";
import {
  privateNoStoreJson,
  rateLimitPropertyTenantApi,
  requirePropertyTenantAuth,
} from "@/lib/properties-tenant-api";

type Ctx = { params: Promise<{ leaseId: string }> };

export async function GET(req: Request, ctxParams: Ctx) {
  const limited = await rateLimitPropertyTenantApi(req, "lease-get", { perIp: 120, windowMs: 60_000 });
  if (limited) return limited;

  const auth = await requirePropertyTenantAuth(req);
  if ("error" in auth) return auth.error;
  const { leaseId } = await ctxParams.params;

  const allowed = await tenantHasLeaseAccess({
    ownerId: auth.ownerId,
    tenantId: auth.tenant.tenantId,
    leaseId,
  });
  if (!allowed) {
    return privateNoStoreJson({ error: "Lease not found" }, { status: 404 });
  }

  const lease = await prisma.propertyLease.findFirst({
    where: { id: leaseId, ownerId: auth.ownerId },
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
  });
  if (!lease) return privateNoStoreJson({ error: "Lease not found" }, { status: 404 });

  const balanceCents = await getPropertyLeaseBalanceCents({
    ownerId: auth.ownerId,
    leaseId: lease.id,
  });

  return privateNoStoreJson({
    lease: {
      ...lease,
      startDate: lease.startDate.toISOString().slice(0, 10),
      endDate: lease.endDate?.toISOString().slice(0, 10) ?? null,
      balanceCents,
    },
  });
}
