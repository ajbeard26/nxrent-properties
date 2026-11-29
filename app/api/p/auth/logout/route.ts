import { NextResponse } from "next/server";
import { revokePropertyTenantSession } from "@/lib/properties-tenant-auth";
import {
  PROPERTY_PORTAL_SESSION_COOKIE,
  readPropertyPortalSessionToken,
  requirePropertyPortalBrowserSession,
} from "@/lib/properties-portal-session";

export async function POST() {
  const session = await requirePropertyPortalBrowserSession();
  const token = await readPropertyPortalSessionToken();
  if (!("error" in session) && token) {
    await revokePropertyTenantSession({ ownerId: session.ownerId, sessionToken: token });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(PROPERTY_PORTAL_SESSION_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}
