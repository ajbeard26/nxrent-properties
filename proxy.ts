import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { verifyEdgeSessionToken } from "@/lib/edge-session";
import { normalizeWorkspaceHostname } from "@/lib/owner-email-verification";

/**
 * NXRENT Properties-only edge proxy (p.nxrent.com).
 * Same Postgres / auth cookies as the main NXRENT app.
 */

function withSecurityHeaders(res: NextResponse, opts: { noStore?: boolean } = {}) {
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (opts.noStore) {
    res.headers.set("Cache-Control", "no-store, max-age=0");
    res.headers.set("Pragma", "no-cache");
  }
  return res;
}

function allowApi(pathname: string): boolean {
  if (pathname.startsWith("/api/p/")) return true;
  if (pathname.startsWith("/api/properties/")) return true;
  if (pathname === "/api/properties") return true;
  if (pathname.startsWith("/api/v1/properties/")) return true;
  if (pathname.startsWith("/api/auth/")) return true;
  if (pathname.startsWith("/api/owner/me")) return true;
  if (pathname.startsWith("/api/owner/workspace-standing")) return true;
  if (pathname.startsWith("/api/agreements")) return true;
  if (pathname.startsWith("/api/notifications")) return true;
  if (pathname.startsWith("/api/session/")) return true;
  if (pathname.startsWith("/api/tenants/options")) return true;
  return false;
}

function allowPath(pathname: string): boolean {
  if (pathname === "/p" || pathname.startsWith("/p/")) return true;
  if (pathname === "/properties" || pathname.startsWith("/properties/")) return true;
  if (pathname === "/agreements" || pathname.startsWith("/agreements/")) return true;
  if (pathname === "/notifications" || pathname.startsWith("/notifications/")) return true;
  if (pathname === "/sign" || pathname.startsWith("/sign/")) return true;
  return false;
}

function getToken(req: NextRequest): string | null {
  const cookie = req.cookies.get("token")?.value;
  if (cookie) return cookie;
  const auth = req.headers.get("authorization");
  if (auth && /^bearer\s+/i.test(auth)) return auth.replace(/^bearer\s+/i, "").trim();
  return null;
}

const PROTECTED_PREFIXES = ["/properties", "/agreements", "/notifications"] as const;

function isProtected(pathname: string): boolean {
  const clean = pathname.split("?")[0].replace(/\/$/, "") || "/";
  return PROTECTED_PREFIXES.some((p) => clean === p || clean.startsWith(`${p}/`));
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  void normalizeWorkspaceHostname(req.headers.get("host") || "");

  if (pathname.startsWith("/api/")) {
    if (!allowApi(pathname)) {
      return withSecurityHeaders(
        NextResponse.json({ error: "Not found", code: "PROPERTIES_ONLY" }, { status: 404 }),
        { noStore: true },
      );
    }
    return withSecurityHeaders(NextResponse.next(), { noStore: true });
  }

  if (allowPath(pathname)) {
    if (isProtected(pathname)) {
      const token = getToken(req);
      const session = token ? await verifyEdgeSessionToken(token) : null;
      if (!session) {
        const login = new URL("/p/owner/login", req.url);
        login.searchParams.set("next", pathname);
        return withSecurityHeaders(NextResponse.redirect(login), { noStore: true });
      }
    }
    return withSecurityHeaders(NextResponse.next(), { noStore: isProtected(pathname) });
  }

  const url = req.nextUrl.clone();
  if (pathname === "/" || pathname === "" || pathname === "/login") {
    url.pathname = "/p/owner/login";
  } else if (pathname === "/owner" || pathname === "/owner/login") {
    url.pathname = "/p/owner/login";
  } else if (pathname === "/tenant" || pathname === "/tenant/login") {
    url.pathname = "/p/tenant/login";
  } else if (pathname === "/accept" || pathname.startsWith("/accept/")) {
    url.pathname = pathname.replace(/^\/accept/, "/p/accept") || "/p/accept";
  } else if (pathname === "/messages" || pathname.startsWith("/messages/") || pathname === "/inbox") {
    url.pathname = "/properties/tickets";
  } else if (pathname.startsWith("/tickets")) {
    url.pathname = "/properties/tickets";
  } else {
    url.pathname = "/p/owner/login";
  }
  return withSecurityHeaders(NextResponse.rewrite(url));
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml|woff2?)$).*)",
  ],
};
