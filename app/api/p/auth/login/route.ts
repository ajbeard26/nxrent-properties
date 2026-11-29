import { NextResponse } from "next/server";
import {
  asOptionalTrimmedString,
  asTrimmedString,
  InputValidationError,
  readJsonObject,
} from "@/lib/api-input";
import { isRateLimited } from "@/lib/rate-limit";
import { clientIpFromRequest } from "@/lib/client-ip";
import { loginPropertyTenantByEmail } from "@/lib/properties-tenant-auth";
import {
  PROPERTY_PORTAL_SESSION_COOKIE,
  propertyPortalSessionCookieOptions,
} from "@/lib/properties-portal-session";

export async function POST(req: Request) {
  const ip = clientIpFromRequest(req);
  if (await isRateLimited(`prop-portal-login:ip:${ip}`, 20, 60_000)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonObject(req);
  } catch (error) {
    if (error instanceof InputValidationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  try {
    const email = asTrimmedString(body.email, "email", { min: 3, max: 320 });
    const password = asTrimmedString(body.password, "password", { min: 8, max: 200 });
    const ownerId = asOptionalTrimmedString(body.ownerId, { max: 80 });

    const result = await loginPropertyTenantByEmail({ email, password, ownerId });
    if ("error" in result) {
      return NextResponse.json(
        {
          error: result.error,
          ...(result.workspaces ? { workspaces: result.workspaces } : {}),
        },
        { status: result.status },
      );
    }

    const res = NextResponse.json({
      ok: true,
      tenantId: result.tenantId,
      ownerId: result.ownerId,
      expiresAt: result.expiresAt.toISOString(),
    });
    res.cookies.set(
      PROPERTY_PORTAL_SESSION_COOKIE,
      result.sessionToken,
      propertyPortalSessionCookieOptions(result.expiresAt),
    );
    return res;
  } catch (error) {
    if (error instanceof InputValidationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
