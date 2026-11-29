import { clearCookieVariants } from "@/lib/auth-cookie";
import { clientIpFromRequest } from "@/lib/client-ip";
import { DEVICE_TRUST_COOKIE } from "@/lib/device-trust";
import { DEMO_COOKIE_NAME } from "@/lib/demo";
import { prisma } from "@/lib/prisma";
import { isRateLimited } from "@/lib/rate-limit";
import { getActualSessionUserLite } from "@/lib/session";
import { SUPPORT_IMPERSONATION_COOKIE } from "@/lib/support-impersonation";
import { NextResponse } from "next/server";

function logoutResponse(req: Request) {
  const res = NextResponse.json({ success: true });
  clearCookieVariants(res, req, "token");
  clearCookieVariants(res, req, DEMO_COOKIE_NAME);
  clearCookieVariants(res, req, DEVICE_TRUST_COOKIE);
  clearCookieVariants(res, req, SUPPORT_IMPERSONATION_COOKIE);
  res.headers.set("Cache-Control", "no-store, max-age=0");
  res.headers.set("Pragma", "no-cache");
  return res;
}

/** Cookie-auth sign-out must be POST (CSRF-safe with SameSite + origin checks in proxy). */
export async function POST(req: Request) {
  const ip = clientIpFromRequest(req);
  if (await isRateLimited(`logout:${ip}`, 60, 60 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many sign-out attempts. Try again shortly." }, { status: 429 });
  }

  const user = await getActualSessionUserLite();

  if (user) {
    await prisma.user.update({
      where: { id: user.id },
      data: { sessionVersion: { increment: 1 } },
    });
  }

  return logoutResponse(req);
}

export async function GET() {
  return NextResponse.json(
    { error: "Use POST /api/auth/logout to sign out." },
    { status: 405, headers: { Allow: "POST", "Cache-Control": "no-store" } },
  );
}
