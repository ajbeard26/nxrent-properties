import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getPropertyLeaseBalanceCents } from "@/lib/properties-ledger";
import { requirePropertyPortalBrowserSession } from "@/lib/properties-portal-session";

export async function GET() {
  const session = await requirePropertyPortalBrowserSession();
  if ("error" in session) {
    return NextResponse.json({ error: session.error }, { status: session.status });
  }

  const parties = await prisma.propertyLeaseTenant.findMany({
    where: {
      tenantId: session.tenantId,
      lease: { ownerId: session.ownerId, archivedAt: null },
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
              city: true,
              state: true,
              postalCode: true,
            },
          },
          unit: { select: { id: true, name: true } },
        },
      },
    },
  });

  const leases = [];
  for (const party of parties) {
    const balanceCents = await getPropertyLeaseBalanceCents({
      ownerId: session.ownerId,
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

  return NextResponse.json({ leases });
}
