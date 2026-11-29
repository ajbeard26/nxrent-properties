import { prisma } from "@/lib/prisma";
import { tenantHasLeaseAccess } from "@/lib/properties-tenant-auth";
import {
  privateNoStoreJson,
  rateLimitPropertyTenantApi,
  requirePropertyTenantAuth,
} from "@/lib/properties-tenant-api";

type Ctx = { params: Promise<{ leaseId: string }> };

export async function GET(req: Request, ctxParams: Ctx) {
  const limited = await rateLimitPropertyTenantApi(req, "lease-notices", { perIp: 120, windowMs: 60_000 });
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

  const notices = await prisma.propertyNotice.findMany({
    where: {
      ownerId: auth.ownerId,
      leaseId,
      status: "PUBLISHED",
      recipients: { some: { tenantId: auth.tenant.tenantId } },
    },
    orderBy: { publishedAt: "desc" },
    select: {
      id: true,
      title: true,
      body: true,
      publishedAt: true,
    },
  });

  return privateNoStoreJson({
    notices: notices.map((n) => ({
      id: n.id,
      title: n.title,
      body: n.body,
      publishedAt: n.publishedAt?.toISOString() ?? null,
    })),
  });
}
