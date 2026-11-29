import {
  asTrimmedString,
  InputValidationError,
  readJsonObject,
} from "@/lib/api-input";
import { prisma } from "@/lib/prisma";
import { revokeAllPropertyTenantSessions } from "@/lib/properties-tenant-auth";
import {
  privateNoStoreJson,
  rateLimitPropertyTenantApi,
  requirePropertyPortalAuth,
} from "@/lib/properties-tenant-api";

/** Revoke all sessions for a tenant (portal credential + tenantId). */
export async function POST(req: Request) {
  const limited = await rateLimitPropertyTenantApi(req, "revoke-sessions", { perIp: 20, windowMs: 60_000 });
  if (limited) return limited;

  const portal = await requirePropertyPortalAuth(req);
  if ("error" in portal) return portal.error;

  let body: Record<string, unknown>;
  try {
    body = await readJsonObject(req);
  } catch (error) {
    if (error instanceof InputValidationError) {
      return privateNoStoreJson({ error: error.message }, { status: error.status });
    }
    return privateNoStoreJson({ error: "Invalid request body" }, { status: 400 });
  }

  try {
    const tenantId = asTrimmedString(body.tenantId, "tenantId", { min: 1, max: 80 });
    const tenant = await prisma.propertyTenant.findFirst({
      where: { id: tenantId, ownerId: portal.ownerId },
      select: { id: true },
    });
    if (!tenant) return privateNoStoreJson({ error: "Tenant not found" }, { status: 404 });

    const revoked = await revokeAllPropertyTenantSessions({
      ownerId: portal.ownerId,
      tenantId: tenant.id,
    });
    return privateNoStoreJson({ ok: true, revoked });
  } catch (error) {
    if (error instanceof InputValidationError) {
      return privateNoStoreJson({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
