import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePropertyPortalBrowserSession } from "@/lib/properties-portal-session";

export async function GET() {
  const session = await requirePropertyPortalBrowserSession();
  if ("error" in session) {
    return NextResponse.json({ error: session.error }, { status: session.status });
  }

  const tenant = await prisma.propertyTenant.findFirst({
    where: { id: session.tenantId, ownerId: session.ownerId, archivedAt: null },
    select: {
      id: true,
      name: true,
      email: true,
      owner: {
        select: {
          propertyPortalConfig: {
            select: { portalDisplayName: true },
          },
          salonName: true,
          name: true,
        },
      },
    },
  });
  if (!tenant) {
    return NextResponse.json({ error: "Tenant not found" }, { status: 404 });
  }

  return NextResponse.json({
    tenant: {
      id: tenant.id,
      name: tenant.name,
      email: tenant.email,
    },
    portalName:
      tenant.owner.propertyPortalConfig?.portalDisplayName?.trim() ||
      tenant.owner.salonName?.trim() ||
      tenant.owner.name?.trim() ||
      "Tenant portal",
  });
}
