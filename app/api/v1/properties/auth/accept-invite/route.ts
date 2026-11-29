import {
  asTrimmedString,
  InputValidationError,
  readJsonObject,
} from "@/lib/api-input";
import { acceptPropertyTenantInvite } from "@/lib/properties-tenant-auth";
import {
  privateNoStoreJson,
  rateLimitPropertyTenantApi,
  requirePropertyPortalAuth,
} from "@/lib/properties-tenant-api";

export async function POST(req: Request) {
  const limited = await rateLimitPropertyTenantApi(req, "accept-invite", { perIp: 15, windowMs: 60_000 });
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
    const token = asTrimmedString(body.token, "token", { min: 16, max: 200 });
    const password = asTrimmedString(body.password, "password", { min: 8, max: 200 });
    const result = await acceptPropertyTenantInvite({
      ownerId: portal.ownerId,
      token,
      password,
    });
    if ("error" in result) {
      return privateNoStoreJson({ error: result.error }, { status: result.status });
    }
    return privateNoStoreJson({
      tenantId: result.tenantId,
      sessionToken: result.sessionToken,
      expiresAt: result.expiresAt.toISOString(),
    });
  } catch (error) {
    if (error instanceof InputValidationError) {
      return privateNoStoreJson({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
