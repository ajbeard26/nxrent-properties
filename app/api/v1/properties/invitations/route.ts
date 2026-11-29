import {
  asTrimmedString,
  InputValidationError,
  readJsonObject,
} from "@/lib/api-input";
import { prisma } from "@/lib/prisma";
import {
  createPropertyTenantInvite,
  revokePropertyTenantInvite,
} from "@/lib/properties-tenant-auth";
import {
  privateNoStoreJson,
  rateLimitPropertyTenantApi,
  requirePropertyPortalAuth,
} from "@/lib/properties-tenant-api";

/** Staff-facing invitation management called by the AMLMH server with portal credentials. */
export async function POST(req: Request) {
  const limited = await rateLimitPropertyTenantApi(req, "invitations", { perIp: 30, windowMs: 60_000 });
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
    const action = asTrimmedString(body.action, "action", { min: 1, max: 40 });

    if (action === "create" || action === "resend") {
      const tenantId = asTrimmedString(body.tenantId, "tenantId", { min: 1, max: 80 });
      const tenant = await prisma.propertyTenant.findFirst({
        where: { id: tenantId, ownerId: portal.ownerId, archivedAt: null },
        select: { id: true, email: true },
      });
      if (!tenant) return privateNoStoreJson({ error: "Tenant not found" }, { status: 404 });

      const invite = await createPropertyTenantInvite({
        ownerId: portal.ownerId,
        tenantId: tenant.id,
        email: tenant.email,
      });
      return privateNoStoreJson({
        inviteId: invite.inviteId,
        token: invite.token,
        expiresAt: invite.expiresAt.toISOString(),
        email: tenant.email,
      }, { status: 201 });
    }

    if (action === "revoke") {
      const inviteId = asTrimmedString(body.inviteId, "inviteId", { min: 1, max: 80 });
      const ok = await revokePropertyTenantInvite({
        ownerId: portal.ownerId,
        inviteId,
      });
      if (!ok) return privateNoStoreJson({ error: "Invite not found" }, { status: 404 });
      return privateNoStoreJson({ ok: true });
    }

    return privateNoStoreJson({ error: "Unknown action" }, { status: 400 });
  } catch (error) {
    if (error instanceof InputValidationError) {
      return privateNoStoreJson({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
