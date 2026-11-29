import { createToken, verifyToken } from "@/lib/auth";
import { authSessionCookieOptions } from "@/lib/auth-cookie";
import { getAuthSessionToken } from "@/lib/auth-session-token";
import { bannedIpGateResponse } from "@/lib/banned-ip";
import { requestWantsNativeSessionToken } from "@/lib/mobile-native-auth";
import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";

const COOKIE_MAX_AGE_SEC = 7 * 24 * 60 * 60;

/**
 * Rotates the session JWT when the current token is still valid (extends rolling window).
 * Native: send `Authorization: Bearer` + `x-nxrent-native: 1` to receive `{ accessToken }`.
 * Browser: cookie is refreshed on the response.
 */
export async function POST(req: Request) {
  const banned = await bannedIpGateResponse(req);
  if (banned) return banned;

  const token = await getAuthSessionToken();
  if (!token) {
    return NextResponse.json({ success: false, error: "Not signed in" }, { status: 401 });
  }

  const payload = verifyToken(token);
  if (!payload) {
    return NextResponse.json({ success: false, error: "Invalid or expired session" }, { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.userId },
    select: { id: true, sessionVersion: true, isActive: true },
  });

  if (!user?.isActive) {
    return NextResponse.json({ success: false, error: "Invalid session" }, { status: 401 });
  }

  if (user.sessionVersion !== payload.sessionVersion) {
    return NextResponse.json({ success: false, error: "Session was revoked" }, { status: 401 });
  }

  const newToken = createToken(user.id, user.sessionVersion);
  const includeAccessToken = requestWantsNativeSessionToken(req);
  const res = NextResponse.json({
    success: true,
    ...(includeAccessToken ? { accessToken: newToken } : {}),
  });

  res.cookies.set("token", newToken, authSessionCookieOptions(req, { maxAge: COOKIE_MAX_AGE_SEC }));
  return res;
}
