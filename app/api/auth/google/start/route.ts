import { NextResponse } from "next/server";
import { signGoogleOAuthState } from "@/lib/google-oauth-state";
import { resolveGoogleOAuthRedirectUri } from "@/lib/google-oauth-redirect";
import { isAllowedNativeOAuthReturnUrl } from "@/lib/native-oauth-return-url";
import { googleOAuthAppOrigin } from "@/lib/site-urls";
import { resolveMappedSalonOwnerIdFromRequest } from "@/lib/workspace-domain";
import { clientIpFromRequest } from "@/lib/client-ip";
import { bannedIpGateResponse } from "@/lib/banned-ip";
import { isRateLimited } from "@/lib/rate-limit";
import { getSessionUserLite } from "@/lib/session";
import { blockDemoMutation } from "@/lib/demo-guard";
import { safeInternalNextPath } from "@/lib/safe-internal-path";
import { canAccessTenantPortal } from "@/lib/tenant-portal-access";

/** Begin Google OAuth for salon owner signup / sign-in / renter link. */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const source = searchParams.get("source") === "login" ? "login" : "register";
  const errorUrl = (code: string) => {
    const u = new URL(source === "login" ? "/login" : "/register", googleOAuthAppOrigin());
    u.searchParams.set("google_error", code);
    return u;
  };

  if (await resolveMappedSalonOwnerIdFromRequest(req)) {
    return NextResponse.json(
      { error: "Google sign-in is only available on the main NXRENT site." },
      { status: 403 },
    );
  }

  const ip = clientIpFromRequest(req);
  const banned = await bannedIpGateResponse(req);
  if (banned) return banned;
  if (await isRateLimited(`google-oauth-start:${ip}`, 30, 60 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });
  }

  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    return NextResponse.redirect(errorUrl("not_configured"));
  }

  const plan = searchParams.get("plan") || "growth";
  const intervalRaw = (searchParams.get("interval") || "month").toLowerCase();
  const interval = intervalRaw === "year" || intervalRaw === "yearly" || intervalRaw === "annual" ? "year" : "month";
  const ref = (searchParams.get("ref") || "").trim().toUpperCase();
  const countryRaw = (searchParams.get("country") || "").trim().toUpperCase();
  const country = countryRaw === "CA" ? "CA" : countryRaw === "US" ? "US" : undefined;
  const timeZone = (searchParams.get("timeZone") || "").trim() || undefined;
  const native = searchParams.get("native") === "1";
  const returnTo = (searchParams.get("return_to") || "").trim();
  const nextPath = safeInternalNextPath(searchParams.get("next"));
  const intentParam = searchParams.get("intent");
  const closeWorkspace = intentParam === "close_workspace";
  const linkTenantGoogle = intentParam === "link_tenant_google";

  const settingsCloseError = (code: string) => {
    const u = new URL("/settings", googleOAuthAppOrigin());
    u.searchParams.set("tab", "account");
    u.searchParams.set("close_error", code);
    return NextResponse.redirect(u);
  };

  const portalLinkError = (code: string) => {
    const u = new URL("/portal/account", googleOAuthAppOrigin());
    u.searchParams.set("tab", "security");
    u.searchParams.set("google_error", code);
    return NextResponse.redirect(u);
  };

  let closeUserId: string | undefined;
  let linkUserId: string | undefined;

  if (closeWorkspace) {
    const user = await getSessionUserLite();
    if (!user || user.role !== "OWNER" || !user.salonOwner) {
      return settingsCloseError("session");
    }
    if (user.salonOwner.userId !== user.id) {
      return settingsCloseError("not_holder");
    }
    const demoBlock = blockDemoMutation(user, "Demo sandboxes close automatically after 12 hours.");
    if (demoBlock) return demoBlock;
    if (user.salonOwner.closureRequestedAt) {
      return settingsCloseError("already_scheduled");
    }
    if (!user.googleSub) {
      return settingsCloseError("not_google");
    }
    closeUserId = user.id;
  }

  if (linkTenantGoogle) {
    const user = await getSessionUserLite();
    if (!user || !canAccessTenantPortal(user)) {
      return portalLinkError("session");
    }
    if (user.googleSub) {
      return portalLinkError("already_linked");
    }
    linkUserId = user.id;
  }

  if (native && (!returnTo || !isAllowedNativeOAuthReturnUrl(returnTo))) {
    return NextResponse.redirect(errorUrl("native_return"));
  }

  let state: string;
  try {
    state = await signGoogleOAuthState({
      source: closeWorkspace || linkTenantGoogle ? "login" : source,
      plan,
      interval,
      ref: ref || undefined,
      country,
      timeZone,
      native: native || undefined,
      appReturnUrl: native ? returnTo : undefined,
      intent: closeWorkspace ? "close_workspace" : linkTenantGoogle ? "link_tenant_google" : undefined,
      closeUserId,
      linkUserId,
      next: nextPath ?? (linkTenantGoogle ? "/portal/account?tab=security" : undefined),
    });
  } catch {
    return NextResponse.redirect(errorUrl("state"));
  }

  const redirectUri = resolveGoogleOAuthRedirectUri(req);

  const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  auth.searchParams.set("client_id", clientId);
  auth.searchParams.set("redirect_uri", redirectUri);
  auth.searchParams.set("response_type", "code");
  auth.searchParams.set("scope", "openid email profile");
  auth.searchParams.set("state", state);
  auth.searchParams.set(
    "prompt",
    closeWorkspace || linkTenantGoogle ? "login" : "select_account",
  );
  auth.searchParams.set("access_type", "online");
  const loginHint = (searchParams.get("login_hint") || searchParams.get("email") || "").trim();
  if (loginHint.includes("@")) {
    auth.searchParams.set("login_hint", loginHint);
  }

  return NextResponse.redirect(auth.toString());
}
