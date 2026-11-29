import "server-only";

import { NextResponse } from "next/server";
import { isRateLimited } from "@/lib/rate-limit";
import { clientIpFromRequest } from "@/lib/client-ip";
import { authenticatePropertyApiKey } from "@/lib/properties-api-keys";
import {
  authenticatePropertyTenantSession,
  type PropertyTenantSessionAuth,
} from "@/lib/properties-tenant-auth";

export function privateNoStoreJson(data: unknown, init?: { status?: number }) {
  return NextResponse.json(data, {
    status: init?.status ?? 200,
    headers: {
      "Cache-Control": "no-store, private, max-age=0",
      Pragma: "no-cache",
      Vary: "Authorization, X-NXRENT-Tenant-Session",
    },
  });
}

export async function rateLimitPropertyTenantApi(
  req: Request,
  bucket: string,
  opts: { perIp: number; windowMs: number },
): Promise<NextResponse | null> {
  const ip = clientIpFromRequest(req);
  if (await isRateLimited(`prop-tenant-api:${bucket}:ip:${ip}`, opts.perIp, opts.windowMs)) {
    return privateNoStoreJson({ error: "Too many requests" }, { status: 429 });
  }
  return null;
}

export async function requirePropertyPortalAuth(req: Request): Promise<
  | {
      ownerId: string;
      keyId: string;
    }
  | { error: NextResponse }
> {
  const auth = await authenticatePropertyApiKey(req.headers.get("authorization"));
  if (!auth) {
    return { error: privateNoStoreJson({ error: "Invalid or missing API credentials" }, { status: 401 }) };
  }
  if (!auth.propertiesModuleEnabled) {
    return {
      error: privateNoStoreJson(
        { error: "Properties is not enabled for this workspace", code: "PROPERTIES_MODULE_DISABLED" },
        { status: 403 },
      ),
    };
  }
  return { ownerId: auth.ownerId, keyId: auth.keyId };
}

export async function requirePropertyTenantAuth(req: Request): Promise<
  | {
      ownerId: string;
      keyId: string;
      tenant: PropertyTenantSessionAuth;
    }
  | { error: NextResponse }
> {
  const portal = await requirePropertyPortalAuth(req);
  if ("error" in portal) return portal;

  const sessionToken =
    req.headers.get("x-nxrent-tenant-session") ||
    req.headers.get("x-tenant-session") ||
    "";

  const tenant = await authenticatePropertyTenantSession({
    ownerId: portal.ownerId,
    sessionToken,
  });
  if (!tenant) {
    return {
      error: privateNoStoreJson(
        { error: "Tenant authentication required", code: "TENANT_SESSION_REQUIRED" },
        { status: 401 },
      ),
    };
  }
  return { ...portal, tenant };
}
