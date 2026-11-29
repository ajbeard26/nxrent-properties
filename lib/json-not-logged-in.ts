import { clearCookieVariants } from "@/lib/auth-cookie";
import { NextResponse } from "next/server";

/** 401 for missing/invalid/revoked session — clears stale auth cookies so the edge proxy stops admitting protected pages. */
export function jsonNotLoggedIn(req: Request, message = "Not logged in") {
  const res = NextResponse.json({ error: message, code: "NOT_AUTHENTICATED" }, { status: 401 });
  clearCookieVariants(res, req, "token");
  res.headers.set("Cache-Control", "no-store, max-age=0");
  res.headers.set("Pragma", "no-cache");
  return res;
}
