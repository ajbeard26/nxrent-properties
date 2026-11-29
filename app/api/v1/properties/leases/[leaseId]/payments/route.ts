import { prisma } from "@/lib/prisma";
import { tenantHasLeaseAccess } from "@/lib/properties-tenant-auth";
import {
  privateNoStoreJson,
  rateLimitPropertyTenantApi,
  requirePropertyTenantAuth,
} from "@/lib/properties-tenant-api";

type Ctx = { params: Promise<{ leaseId: string }> };

export async function GET(req: Request, ctxParams: Ctx) {
  const limited = await rateLimitPropertyTenantApi(req, "lease-payments", { perIp: 120, windowMs: 60_000 });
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

  const entries = await prisma.propertyLedgerEntry.findMany({
    where: { ownerId: auth.ownerId, leaseId },
    orderBy: { occurredAt: "desc" },
    select: {
      id: true,
      type: true,
      amountCents: true,
      description: true,
      occurredAt: true,
    },
  });

  return privateNoStoreJson({
    entries: entries.map((e) => ({
      ...e,
      occurredAt: e.occurredAt.toISOString(),
    })),
  });
}
