import { NextResponse } from "next/server";
import type { UserRole } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { createToken } from "@/lib/auth";
import { authSessionCookieOptions } from "@/lib/auth-cookie";
import { verifyGoogleOAuthState } from "@/lib/google-oauth-state";
import { exchangeGoogleAuthorizationCode, verifyGoogleIdToken } from "@/lib/google-oauth";
import { provisionNewOwnerFromGoogle } from "@/lib/owner-google-signup";
import { canUpgradeRenterToOwner } from "@/lib/provision-owner-workspace";
import {
  linkLoggedInTenantWithGoogle,
  signInTenantWithGoogleDetailed,
} from "@/lib/tenant-google-auth";
import { findUserByEmailVariants } from "@/lib/user-by-email";
import { resolveGoogleOAuthRedirectUri } from "@/lib/google-oauth-redirect";
import { isAllowedNativeOAuthReturnUrl } from "@/lib/native-oauth-return-url";
import { resolveMappedSalonOwnerIdFromRequest } from "@/lib/workspace-domain";
import { clientIpFromRequest } from "@/lib/client-ip";
import { requestIpIsBanned } from "@/lib/banned-ip";
import { purgeSalonOwnerAndUsers } from "@/lib/owner-purge";
import { googleSignupRejectCode, signupDeadDomainKey, signupDeadEmailKey, DEAD_HOLD_MS } from "@/lib/signup-email-guard";
import { isTrustedMailDomain, smtpRejectsRecipient } from "@/lib/signup-email-policy";
import { isRateLimited, saturateRateLimit } from "@/lib/rate-limit";
import { assignOwnerVerificationCode } from "@/lib/owner-email-verification";
import { getSmtpConfig, sendOwnerVerificationEmail } from "@/lib/email";
import { isOwnerSignupVerificationEnabled } from "@/lib/platform-policy";
import { googleOAuthAppOrigin } from "@/lib/site-urls";
import { recordSuccessfulLoginPresence } from "@/lib/auth-login-success";
import { safeInternalNextPath } from "@/lib/safe-internal-path";
import {
  tryTeamInviteGoogleSignIn,
} from "@/lib/team-invite-google-auth";

function redirectWithError(path: "/register" | "/login", code: string) {
  const u = new URL(path, googleOAuthAppOrigin());
  u.searchParams.set("google_error", code);
  return NextResponse.redirect(u);
}

/** Prefer /login so invited renters are not dumped onto owner signup. */
async function webEntryPathFromState(state: string | null): Promise<"/register" | "/login"> {
  if (!state) return "/login";
  try {
    const payload = await verifyGoogleOAuthState(state);
    return payload.source === "login" ? "/login" : "/register";
  } catch {
    return "/login";
  }
}

function redirectOnboarding(req: Request, token: string, path: string) {
  const u = new URL(path, googleOAuthAppOrigin());
  const res = NextResponse.redirect(u);
  res.cookies.set("token", token, authSessionCookieOptions(req));
  return res;
}

function redirectSettingsCloseError(code: string) {
  const u = new URL("/settings", googleOAuthAppOrigin());
  u.searchParams.set("tab", "account");
  u.searchParams.set("close_error", code);
  return NextResponse.redirect(u);
}

function redirectPortalGoogle(code: "linked" | string, isError: boolean) {
  const u = new URL("/portal/account", googleOAuthAppOrigin());
  u.searchParams.set("tab", "security");
  if (isError) u.searchParams.set("google_error", code);
  else u.searchParams.set("google", code);
  return NextResponse.redirect(u);
}

export async function GET(req: Request) {
  if (await resolveMappedSalonOwnerIdFromRequest(req)) {
    return NextResponse.json({ error: "Google sign-in is only available on the main NXRENT site." }, { status: 403 });
  }

  const ip = clientIpFromRequest(req);
  const userAgent = req.headers.get("user-agent")?.slice(0, 512) ?? null;
  if (await requestIpIsBanned(req)) {
    return redirectWithError("/login", "ip_blocked");
  }
  if (await isRateLimited(`google-oauth-callback:${ip}`, 40, 60 * 60 * 1000)) {
    const limitedPath = await webEntryPathFromState(new URL(req.url).searchParams.get("state"));
    return redirectWithError(limitedPath, "rate_limited");
  }

  const { searchParams } = new URL(req.url);
  const err = searchParams.get("error");
  if (err) {
    const stateOnError = searchParams.get("state");
    if (stateOnError) {
      try {
        const errPayload = await verifyGoogleOAuthState(stateOnError);
        if (errPayload.intent === "close_workspace") {
          return redirectSettingsCloseError(err === "access_denied" ? "cancelled" : "oauth");
        }
        if (errPayload.intent === "link_tenant_google") {
          return redirectPortalGoogle(err === "access_denied" ? "cancelled" : "oauth", true);
        }
        return redirectWithError(
          errPayload.source === "login" ? "/login" : "/register",
          err === "access_denied" ? "cancelled" : "oauth",
        );
      } catch {
        /* use default login error route */
      }
    }
    return redirectWithError("/login", err === "access_denied" ? "cancelled" : "oauth");
  }

  const code = searchParams.get("code");
  const state = searchParams.get("state");
  if (!code || !state) {
    return redirectWithError(await webEntryPathFromState(state), "missing_code");
  }

  let statePayload: Awaited<ReturnType<typeof verifyGoogleOAuthState>>;
  try {
    statePayload = await verifyGoogleOAuthState(state);
  } catch {
    return redirectWithError("/register", "bad_state");
  }
  const webEntryPath: "/register" | "/login" = statePayload.source === "login" ? "/login" : "/register";

  const native = statePayload.native === true;
  const appReturn =
    typeof statePayload.appReturnUrl === "string" && statePayload.appReturnUrl.trim()
      ? statePayload.appReturnUrl.trim()
      : "";
  if (native && (!appReturn || !isAllowedNativeOAuthReturnUrl(appReturn))) {
    return redirectWithError(webEntryPath, "bad_state");
  }

  const fail = (code: string) => {
    if (native && appReturn) {
      const u = new URL(appReturn);
      u.searchParams.set("google_error", code);
      return NextResponse.redirect(u.toString());
    }
    return redirectWithError(webEntryPath, code);
  };

  const succeed = (token: string, webPath: string) => {
    const dest = safeInternalNextPath(webPath) ?? webPath;
    if (native && appReturn) {
      const u = new URL(appReturn);
      u.searchParams.set("access_token", token);
      u.searchParams.set("next", dest);
      return NextResponse.redirect(u.toString());
    }
    return redirectOnboarding(req, token, dest);
  };

  const teamInviteRedirect = (inviteToken: string) => {
    const fromState = safeInternalNextPath(statePayload.next ?? null);
    if (fromState) return fromState;
    return `/team/accept?token=${encodeURIComponent(inviteToken)}`;
  };

  async function signInForTeamInvite(params: {
    userId: string;
    sessionVersion: number;
    inviteToken: string;
    role: UserRole;
    ownerId?: string | null;
  }) {
    try {
      await recordSuccessfulLoginPresence(req, {
        userId: params.userId,
        role: params.role,
        ip,
        userAgent,
        ownerId: params.ownerId ?? null,
      });
    } catch (e) {
      console.error("[google/callback] team invite login presence", e);
    }
    const token = createToken(params.userId, params.sessionVersion);
    return succeed(token, teamInviteRedirect(params.inviteToken));
  }

  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    return fail("not_configured");
  }

  const redirectUri = resolveGoogleOAuthRedirectUri(req);

  let idToken: string;
  try {
    const tok = await exchangeGoogleAuthorizationCode({
      code,
      redirectUri,
      clientId,
      clientSecret,
    });
    if (!tok.id_token) {
      return fail("no_id_token");
    }
    idToken = tok.id_token;
  } catch {
    return fail("token_exchange");
  }

  let claims: Awaited<ReturnType<typeof verifyGoogleIdToken>>;
  try {
    claims = await verifyGoogleIdToken(idToken, clientId);
  } catch {
    return fail("bad_id_token");
  }

  const normalizedEmail = claims.email?.trim().toLowerCase();
  if (!normalizedEmail) {
    return fail("no_email");
  }

  if (statePayload.intent === "close_workspace") {
    // Old OAuth links never imply consent to the new irreversible policy.
    return redirectSettingsCloseError("confirm_permanent");
  }

  if (statePayload.intent === "link_tenant_google") {
    const linkUserId = statePayload.linkUserId?.trim();
    if (!linkUserId) {
      return redirectPortalGoogle("session", true);
    }
    const linked = await linkLoggedInTenantWithGoogle(linkUserId, claims);
    if (!linked.ok) {
      const code =
        linked.reason === "email_mismatch"
          ? "google_mismatch"
          : linked.reason === "sub_taken" || linked.reason === "already_linked_other"
            ? "google_in_use"
            : linked.reason === "no_user"
              ? "session"
              : "link_failed";
      return redirectPortalGoogle(code, true);
    }
    try {
      await recordSuccessfulLoginPresence(req, {
        userId: linked.user.id,
        role: linked.user.role,
        ip,
        userAgent,
        ownerId: linked.user.tenant?.location?.ownerId ?? null,
      });
    } catch (e) {
      console.error("[google/callback] tenant link presence", e);
    }
    const token = createToken(linked.user.id, linked.user.sessionVersion);
    return succeed(token, "/portal/account?tab=security&google=linked");
  }

  if (statePayload.intent !== "close_workspace" && statePayload.intent !== "link_tenant_google") {
    const teamInviteSession = await tryTeamInviteGoogleSignIn(claims);
    if (teamInviteSession) {
      return signInForTeamInvite({
        userId: teamInviteSession.userId,
        sessionVersion: teamInviteSession.sessionVersion,
        inviteToken: teamInviteSession.inviteToken,
        role: "OWNER",
      });
    }
  }

  const existingLinked = await prisma.user.findFirst({
    where: { googleSub: claims.sub, role: "OWNER", isActive: true },
    include: { salonOwner: true },
  });

  if (existingLinked && (!existingLinked.salonOwner || existingLinked.salonOwner.closureReason === "PERMANENT_OWNER_REQUESTED")) {
    return succeed(createToken(existingLinked.id, existingLinked.sessionVersion), "/returning-customer");
  }

  if (existingLinked?.salonOwner && existingLinked.salonOwner.userId === existingLinked.id) {
    try {
      await recordSuccessfulLoginPresence(req, {
        userId: existingLinked.id,
        role: existingLinked.role,
        ip,
        userAgent,
        ownerId: existingLinked.salonOwner.id,
      });
    } catch (e) {
      console.error("[google/callback] login presence", e);
    }
    const token = createToken(existingLinked.id, existingLinked.sessionVersion);
    const dest = existingLinked.salonOwner.onboardingCompleted ? "/dashboard" : "/onboarding/google";
    return succeed(token, dest);
  }

  const tenantResult = await signInTenantWithGoogleDetailed(claims);
  if (tenantResult.ok && tenantResult.user.tenant) {
    const tenantSession = tenantResult.user;
    // Dual-access primary owners: Google SSO lands in the owner workspace (portal remains available in-app).
    const primaryOwner =
      tenantSession.role === "OWNER" &&
      tenantSession.salonOwner &&
      tenantSession.salonOwner.userId === tenantSession.id;
    if (primaryOwner && tenantSession.salonOwner) {
      try {
        await recordSuccessfulLoginPresence(req, {
          userId: tenantSession.id,
          role: "OWNER",
          ip,
          userAgent,
          ownerId: tenantSession.salonOwner.id,
        });
      } catch (e) {
        console.error("[google/callback] dual-owner login presence", e);
      }
      const token = createToken(tenantSession.id, tenantSession.sessionVersion);
      const dest = tenantSession.salonOwner.onboardingCompleted ? "/dashboard" : "/onboarding/google";
      return succeed(token, dest);
    }

    const loginOwnerId = tenantSession.tenant?.location?.ownerId ?? null;
    try {
      await recordSuccessfulLoginPresence(req, {
        userId: tenantSession.id,
        role: "TENANT",
        ip,
        userAgent,
        ownerId: loginOwnerId,
      });
    } catch (e) {
      console.error("[google/callback] tenant login presence", e);
    }
    const token = createToken(tenantSession.id, tenantSession.sessionVersion);
    const fromState = safeInternalNextPath(statePayload.next ?? null);
    const portalNext =
      fromState && (fromState === "/portal" || fromState.startsWith("/portal/"))
        ? fromState
        : "/portal";
    return succeed(token, portalNext);
  }
  if (!tenantResult.ok && statePayload.source === "login") {
    if (tenantResult.reason === "email_mismatch" || tenantResult.reason === "already_linked_other") {
      return fail("google_mismatch");
    }
    if (tenantResult.reason === "sub_taken") {
      return fail("google_in_use");
    }
  }

  const existingEmail = await findUserByEmailVariants(normalizedEmail, {
    include: { salonOwner: true, tenant: { select: { id: true, status: true } } },
  });
  if (existingEmail?.role === "TENANT" && existingEmail.tenant) {
    if (existingEmail.tenant.status === "INACTIVE" || !existingEmail.isActive) {
      return fail("inactive_portal");
    }
    if (statePayload.source === "login") {
      if (existingEmail.googleSub && existingEmail.googleSub !== claims.sub) {
        return fail("google_mismatch");
      }
      return fail("renter_invite");
    }
    return fail("renter_exists");
  }
  if (existingEmail && !existingEmail.googleSub && !canUpgradeRenterToOwner(existingEmail)) {
    return fail("email_exists");
  }

  if (statePayload.source === "login") {
    return fail("no_account");
  }

  if (existingEmail && canUpgradeRenterToOwner(existingEmail)) {
    return fail("renter_exists");
  }

  const verEnabled = await isOwnerSignupVerificationEnabled();
  if (verEnabled && !claims.email_verified) {
    const smtp = await getSmtpConfig();
    if (!smtp.enabled || !smtp.host || !smtp.user || !smtp.pass) {
      return fail("verify_smtp");
    }
  }

  let userId: string;
  let sessionVersion: number;
  let needsVerify: boolean;
  let newOwnerWorkspaceId: string | null = null;

  try {
    const { user, owner: provisionedOwner } = await provisionNewOwnerFromGoogle(
      claims,
      statePayload.plan,
      statePayload.interval,
      { country: statePayload.country, timeZone: statePayload.timeZone },
    );
    newOwnerWorkspaceId = provisionedOwner.id;
    userId = user.id;
    sessionVersion = user.sessionVersion;
    needsVerify = false;

    if (verEnabled) {
      if (claims.email_verified) {
        await prisma.user.update({
          where: { id: user.id },
          data: { ownerEmailVerifiedAt: new Date(), signupStatus: "ACTIVE" },
        });
      } else {
        const codeStr = await assignOwnerVerificationCode(user.id);
        const send = await sendOwnerVerificationEmail({
          to: normalizedEmail,
          ownerName: user.name || "there",
          code: codeStr,
          expiresHours: 48,
          ownerId: provisionedOwner.id,
        });
        if (!send.ok) {
          try {
            await purgeSalonOwnerAndUsers(provisionedOwner.id);
          } catch (purgeErr) {
            console.error("[google/callback] verify rollback failed", purgeErr);
          }
          const recipientRejected = smtpRejectsRecipient(send.error);
          if (recipientRejected) {
            const domain = normalizedEmail.split("@")[1] ?? "";
            await saturateRateLimit(signupDeadEmailKey(normalizedEmail), DEAD_HOLD_MS);
            if (domain && !isTrustedMailDomain(domain)) {
              await saturateRateLimit(signupDeadDomainKey(domain), DEAD_HOLD_MS);
            }
            return fail("undeliverable_email");
          }
          return fail("verify_send");
        }
        needsVerify = true;
      }
    } else {
      await prisma.user.update({
        where: { id: user.id },
        data: { ownerEmailVerifiedAt: new Date(), signupStatus: "ACTIVE" },
      });
    }
  } catch (e) {
    const rejected = googleSignupRejectCode(e);
    if (rejected) return fail(rejected);
    const msg = e instanceof Error ? e.message : "";
    if (msg === "EMAIL_PASSWORD_EXISTS") return fail("email_exists");
    if (msg === "TENANT_USE_PORTAL") return fail("renter_exists");
    if (msg === "EMAIL_GOOGLE_CONFLICT" || msg === "OWNER_EMAIL_EXISTS") {
      return fail("email_conflict");
    }
    console.error("[google/callback] provision error", e);
    return fail("provision");
  }

  try {
    await recordSuccessfulLoginPresence(req, {
      userId,
      role: "OWNER",
      ip,
      userAgent,
      ownerId: newOwnerWorkspaceId,
    });
  } catch (e) {
    console.error("[google/callback] login presence (new owner)", e);
  }

  const token = createToken(userId, sessionVersion);
  if (needsVerify) {
    if (native && appReturn) {
      const u = new URL(appReturn);
      u.searchParams.set("access_token", token);
      u.searchParams.set("next", "/verify-email");
      return NextResponse.redirect(u.toString());
    }
    const u = new URL("/verify-email", googleOAuthAppOrigin());
    const res = NextResponse.redirect(u);
    res.cookies.set("token", token, authSessionCookieOptions(req));
    return res;
  }

  return succeed(token, "/onboarding/google");
}
