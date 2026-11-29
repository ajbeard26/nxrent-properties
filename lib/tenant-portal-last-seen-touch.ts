import { prisma } from "@/lib/prisma";
import { TENANT_PORTAL_LAST_SEEN_TOUCH_MS } from "@/lib/tenant-portal-presence";

/** Throttled heartbeat when a renter loads the portal. */
export async function touchTenantPortalLastSeenThrottled(tenantId: string): Promise<void> {
  const threshold = new Date(Date.now() - TENANT_PORTAL_LAST_SEEN_TOUCH_MS);
  await prisma.tenant.updateMany({
    where: {
      id: tenantId,
      OR: [{ portalLastSeenAt: null }, { portalLastSeenAt: { lt: threshold } }],
    },
    data: { portalLastSeenAt: new Date() },
  });
}
