import { revokePropertyTenantSession } from "@/lib/properties-tenant-auth";
import {
  privateNoStoreJson,
  rateLimitPropertyTenantApi,
  requirePropertyPortalAuth,
} from "@/lib/properties-tenant-api";

export async function POST(req: Request) {
  const limited = await rateLimitPropertyTenantApi(req, "logout", { perIp: 60, windowMs: 60_000 });
  if (limited) return limited;

  const portal = await requirePropertyPortalAuth(req);
  if ("error" in portal) return portal.error;

  const sessionToken =
    req.headers.get("x-nxrent-tenant-session") ||
    req.headers.get("x-tenant-session") ||
    "";
  if (!sessionToken) {
    return privateNoStoreJson({ ok: true });
  }

  await revokePropertyTenantSession({
    ownerId: portal.ownerId,
    sessionToken,
  });
  return privateNoStoreJson({ ok: true });
}
