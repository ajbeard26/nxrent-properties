import { prisma } from "@/lib/prisma";
import {
  privateNoStoreJson,
  rateLimitPropertyTenantApi,
  requirePropertyTenantAuth,
} from "@/lib/properties-tenant-api";

type Ctx = { params: Promise<{ noticeId: string }> };

export async function GET(req: Request, ctxParams: Ctx) {
  const limited = await rateLimitPropertyTenantApi(req, "notice-get", { perIp: 120, windowMs: 60_000 });
  if (limited) return limited;

  const auth = await requirePropertyTenantAuth(req);
  if ("error" in auth) return auth.error;
  const { noticeId } = await ctxParams.params;

  const notice = await prisma.propertyNotice.findFirst({
    where: {
      id: noticeId,
      ownerId: auth.ownerId,
      status: "PUBLISHED",
      recipients: { some: { tenantId: auth.tenant.tenantId } },
    },
    select: {
      id: true,
      title: true,
      body: true,
      publishedAt: true,
      leaseId: true,
    },
  });
  if (!notice) return privateNoStoreJson({ error: "Notice not found" }, { status: 404 });

  return privateNoStoreJson({
    notice: {
      ...notice,
      publishedAt: notice.publishedAt?.toISOString() ?? null,
    },
  });
}
