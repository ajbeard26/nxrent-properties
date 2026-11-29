import "server-only";

import { cookies } from "next/headers";
import {
  authenticatePropertyTenantSession,
  type PropertyTenantSessionAuth,
} from "@/lib/properties-tenant-auth";

export const PROPERTY_PORTAL_SESSION_COOKIE = "nxrent_p_session";

export function propertyPortalSessionCookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    expires: expiresAt,
  };
}

export async function readPropertyPortalSessionToken(): Promise<string | null> {
  const jar = await cookies();
  return jar.get(PROPERTY_PORTAL_SESSION_COOKIE)?.value?.trim() || null;
}

export async function requirePropertyPortalBrowserSession(): Promise<
  PropertyTenantSessionAuth | { error: string; status: number }
> {
  const token = await readPropertyPortalSessionToken();
  if (!token) return { error: "Sign in required.", status: 401 };
  const session = await authenticatePropertyTenantSession({ sessionToken: token });
  if (!session) return { error: "Session expired. Sign in again.", status: 401 };
  return session;
}
