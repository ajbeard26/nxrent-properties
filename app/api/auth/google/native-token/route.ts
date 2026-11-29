import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createToken } from "@/lib/auth";
import { authSessionCookieOptions } from "@/lib/auth-cookie";
import { verifyGoogleIdToken } from "@/lib/google-oauth";
import { requestWantsNativeSessionToken } from "@/lib/mobile-native-auth";
import { workspaceHostApiGate } from "@/lib/owner-workspace-gate";
import { getOwnerAccessContext } from "@/lib/owner-permissions";
import { ownerPrimaryNeedsEmailVerification } from "@/lib/owner-email-verification";
import { clientIpFromRequest } from "@/lib/client-ip";
import { bannedIpGateResponse } from "@/lib/banned-ip";
import { isRateLimited, saturateRateLimit } from "@/lib/rate-limit";
import { resolveMappedSalonOwnerIdFromRequest } from "@/lib/workspace-domain";
import { recordSuccessfulLoginPresence } from "@/lib/auth-login-success";
import { resolveLinkedWorkspaceRoles } from "@/lib/tenant-portal-access";
import { provisionNewOwnerFromGoogle } from "@/lib/owner-google-signup";
import { signInTenantWithGoogle } from "@/lib/tenant-google-auth";
import { findUserByEmailVariants } from "@/lib/user-by-email";
import { tryTeamInviteGoogleSignIn } from "@/lib/team-invite-google-auth";
import { assignOwnerVerificationCode } from "@/lib/owner-email-verification";
import { getSmtpConfig, sendOwnerVerificationEmail } from "@/lib/email";
import { isOwnerSignupVerificationEnabled } from "@/lib/platform-policy";
import { purgeSalonOwnerAndUsers } from "@/lib/owner-purge";
import {
  SignupEmailRejected,
  signupDeadDomainKey,
  signupDeadEmailKey,
  DEAD_HOLD_MS,
} from "@/lib/signup-email-guard";
import { isTrustedMailDomain, smtpRejectsRecipient } from "@/lib/signup-email-policy";

const COOKIE_MAX_AGE_SEC = 7 * 24 * 60 * 60;

import { googleOAuthClientAudiences } from "@/lib/google-oauth-audiences";

/** Exchange a Google ID token from the native app for an NXRENT session (Bearer + cookie). */
export async function POST(req: Request) {
  if (await resolveMappedSalonOwnerIdFromRequest(req)) {
    return NextResponse.json({ error: "Google sign-in is only available on the main NXRENT site." }, { status: 403 });
  }

  const ip = clientIpFromRequest(req);
  const banned = await bannedIpGateResponse(req);
  if (banned) return banned;
  if (await isRateLimited(`google-native-token:${ip}`, 40, 60 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    idToken?: unknown;
    mode?: unknown;
    plan?: unknown;
    interval?: unknown;
    country?: unknown;
    timeZone?: unknown;
  };
  const idToken = typeof body.idToken === "string" ? body.idToken.trim() : "";
  const mode = body.mode === "signup" ? "signup" : "signin";
  const plan = typeof body.plan === "string" ? body.plan.trim().toLowerCase() : "growth";
  const intervalRaw =
    typeof body.interval === "string" ? body.interval.trim().toLowerCase() : "month";
  const interval =
    intervalRaw === "year" || intervalRaw === "yearly" || intervalRaw === "annual" ? "year" : "month";
  const countryRaw =
    typeof body.country === "string" ? body.country.trim().toUpperCase() : "";
  const country = countryRaw === "CA" ? "CA" : countryRaw === "US" ? "US" : undefined;
  const timeZone =
    typeof body.timeZone === "string" && body.timeZone.trim() ? body.timeZone.trim() : undefined;
  if (!idToken) {
    return NextResponse.json({ error: "idToken is required" }, { status: 400 });
  }

  const audiences = googleOAuthClientAudiences();
  if (!audiences.length) {
    return NextResponse.json({ error: "Google sign-in is not configured on this server." }, { status: 503 });
  }

  let claims: Awaited<ReturnType<typeof verifyGoogleIdToken>> | null = null;
  for (const aud of audiences) {
    try {
      claims = await verifyGoogleIdToken(idToken, aud);
      break;
    } catch {
      /* try next client id */
    }
  }
  if (!claims) {
    return NextResponse.json({ error: "Invalid or expired Google credential." }, { status: 401 });
  }

  let user = await prisma.user.findFirst({
    where: { googleSub: claims.sub, isActive: true },
    include: {
      salonOwner: true,
      tenant: {
        include: {
          location: { select: { ownerId: true } },
          suite: {
            include: {
              location: {
                include: { owner: { select: { id: true } } },
              },
            },
          },
        },
      },
    },
  });

  if (!user && mode === "signin") {
    const tenantSession = await signInTenantWithGoogle({
      sub: claims.sub,
      email: claims.email,
      name: claims.name,
      given_name: claims.given_name,
      family_name: claims.family_name,
    });
    if (tenantSession) {
      user = tenantSession;
    }
  }

  if (!user && mode === "signin") {
    const teamInviteSession = await tryTeamInviteGoogleSignIn({
      sub: claims.sub,
      email: claims.email,
      email_verified: claims.email_verified,
      name: claims.name,
      given_name: claims.given_name,
      family_name: claims.family_name,
    });
    if (teamInviteSession) {
      user = await prisma.user.findUnique({
        where: { id: teamInviteSession.userId },
        include: {
          salonOwner: true,
          tenant: {
            include: {
              location: { select: { ownerId: true } },
              suite: { include: { location: { include: { owner: { select: { id: true } } } } } },
            },
          },
        },
      });
    }
  }

  if (!user && mode === "signin") {
    return NextResponse.json({ success: false, error: "No NXRENT account is linked to this Google identity." }, { status: 401 });
  }

  if (!user && mode === "signup") {
    const normalizedEmail = claims.email?.trim().toLowerCase();
    if (!normalizedEmail) {
      return NextResponse.json({ success: false, error: "Google did not return an email for this account." }, { status: 400 });
    }

    const tenantSession = await signInTenantWithGoogle({
      sub: claims.sub,
      email: claims.email,
      name: claims.name,
      given_name: claims.given_name,
      family_name: claims.family_name,
    });
    if (tenantSession) {
      user = tenantSession;
    } else {
      const existingEmail = await findUserByEmailVariants(normalizedEmail, {
        include: { salonOwner: true, tenant: { select: { id: true, status: true } } },
      });
      if (existingEmail?.role === "TENANT" && existingEmail.tenant) {
        if (existingEmail.tenant.status === "INACTIVE" || !existingEmail.isActive) {
          return NextResponse.json(
            {
              success: false,
              error: "This renter portal is no longer active. Ask your salon owner to send a new invite.",
              code: "INACTIVE_PORTAL",
            },
            { status: 403 },
          );
        }
        const recovered = await signInTenantWithGoogle({
          sub: claims.sub,
          email: claims.email,
          name: claims.name,
          given_name: claims.given_name,
          family_name: claims.family_name,
        });
        if (recovered) {
          user = recovered;
        } else {
          return NextResponse.json(
            {
              success: false,
              error: "This email is linked to a renter portal. Sign in to open your portal — not owner signup.",
              code: "RENTER_USE_PORTAL",
            },
            { status: 409 },
          );
        }
      }
      if (existingEmail && !existingEmail.googleSub) {
        return NextResponse.json({ success: false, error: "An account with this email already exists." }, { status: 409 });
      }

      const verEnabled = await isOwnerSignupVerificationEnabled();
    if (verEnabled && !claims.email_verified) {
      const smtp = await getSmtpConfig();
      if (!smtp.enabled || !smtp.host || !smtp.user || !smtp.pass) {
        return NextResponse.json({ success: false, error: "Email verification is unavailable right now." }, { status: 503 });
      }
    }

    try {
      const { user: createdUser, owner: createdOwner } = await provisionNewOwnerFromGoogle(
        {
          sub: claims.sub,
          email: claims.email,
          email_verified: claims.email_verified,
          name: claims.name,
          given_name: claims.given_name,
          family_name: claims.family_name,
        },
        plan,
        interval,
        { country, timeZone },
      );

      user = await prisma.user.findUnique({
        where: { id: createdUser.id },
        include: {
          salonOwner: true,
          tenant: {
            include: {
              location: { select: { ownerId: true } },
              suite: { include: { location: { include: { owner: { select: { id: true } } } } } },
            },
          },
        },
      });
      if (!user) {
        return NextResponse.json({ success: false, error: "Could not finish account setup." }, { status: 500 });
      }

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
            ownerId: createdOwner.id,
          });
          if (!send.ok) {
            try {
              await purgeSalonOwnerAndUsers(createdOwner.id);
            } catch (purgeErr) {
              console.error("[google/native-token] verify rollback failed", purgeErr);
            }
            const recipientRejected = smtpRejectsRecipient(send.error);
            if (recipientRejected) {
              const domain = normalizedEmail.split("@")[1] ?? "";
              await saturateRateLimit(signupDeadEmailKey(normalizedEmail), DEAD_HOLD_MS);
              if (domain && !isTrustedMailDomain(domain)) {
                await saturateRateLimit(signupDeadDomainKey(domain), DEAD_HOLD_MS);
              }
              return NextResponse.json(
                {
                  success: false,
                  error: "That email address cannot receive mail. Use the inbox you actually check.",
                  code: "UNDELIVERABLE_EMAIL",
                },
                { status: 400 },
              );
            }
            return NextResponse.json({ success: false, error: "Could not send verification email." }, { status: 503 });
          }
        }
      } else {
        await prisma.user.update({
          where: { id: user.id },
          data: { ownerEmailVerifiedAt: new Date(), signupStatus: "ACTIVE" },
        });
      }
    } catch (e) {
      if (e instanceof SignupEmailRejected) {
        const status = e.code === "DNS_UNAVAILABLE" ? 503 : e.code === "DOMAIN_RATE_LIMITED" ? 429 : 400;
        return NextResponse.json({ success: false, error: e.message, code: e.code }, { status });
      }
      const msg = e instanceof Error ? e.message : "";
      if (msg === "EMAIL_PASSWORD_EXISTS") {
        return NextResponse.json({ success: false, error: "An account with this email already exists." }, { status: 409 });
      }
      if (msg === "TENANT_USE_PORTAL") {
        return NextResponse.json(
          {
            success: false,
            error: "This email is linked to a renter portal. Sign in instead.",
            code: "RENTER_USE_PORTAL",
          },
          { status: 409 },
        );
      }
      if (msg === "EMAIL_GOOGLE_CONFLICT" || msg === "OWNER_EMAIL_EXISTS") {
        return NextResponse.json({ success: false, error: "This email is already linked to another account." }, { status: 409 });
      }
      if (msg === "USE_LOGIN") {
        return NextResponse.json({ success: false, error: "This Google account already exists. Use sign in instead." }, { status: 409 });
      }
      console.error("[google/native-token] provision error", e);
      return NextResponse.json({ success: false, error: "Could not create account from Google." }, { status: 500 });
    }
    }
  }

  if (!user) {
    return NextResponse.json({ success: false, error: "Google sign-in failed." }, { status: 401 });
  }

  if (user.role === "ADMIN") {
    return NextResponse.json({ success: false, error: "This account uses the web admin console." }, { status: 403 });
  }

  const userAgent = req.headers.get("user-agent")?.slice(0, 512) ?? null;

  const hostBlock = await workspaceHostApiGate(req, {
    id: user.id,
    role: user.role,
    salonOwner: user.salonOwner,
    tenant: user.tenant,
  });
  if (hostBlock) {
    const payload = (await hostBlock.json()) as { error?: string };
    return NextResponse.json(
      { success: false, error: payload.error ?? "Sign-in is not allowed on this domain." },
      { status: hostBlock.status },
    );
  }

  let redirectTo = user.role === "TENANT" ? "/portal" : user.role === "OWNER" ? "/dashboard" : "/";

  if (user.role === "OWNER" && user.salonOwner) {
    const ownerCtx = await getOwnerAccessContext({
      id: user.id,
      role: user.role,
      salonOwner: {
        id: user.salonOwner.id,
        selectedPlan: user.salonOwner.selectedPlan,
        workspaceStanding: user.salonOwner.workspaceStanding,
        workspaceStandingNote: user.salonOwner.workspaceStandingNote,
      },
    });
    if (ownerCtx?.workspaceStanding === "SUSPENDED") {
      redirectTo = "/workspace-suspended";
    } else if (ownerCtx?.workspaceStanding === "PAYMENT_REQUIRED") {
      redirectTo = "/account-status";
    }
  }

  const needsEmailVerification = await ownerPrimaryNeedsEmailVerification({
    id: user.id,
    role: user.role,
    ownerEmailVerifiedAt: user.ownerEmailVerifiedAt,
    salonOwner: user.salonOwner ? { userId: user.salonOwner.userId } : null,
  });
  if (user.role === "OWNER" && user.salonOwner?.closureReason === "VOLUNTARY_OWNER_REQUESTED") redirectTo = "/settings?tab=account&section=close";
  if (user.role === "OWNER" && (!user.salonOwner || user.salonOwner.closureReason === "PERMANENT_OWNER_REQUESTED")) redirectTo = "/returning-customer";

  const loginOwnerId = user.salonOwner?.id ?? user.tenant?.location?.ownerId ?? null;
  await recordSuccessfulLoginPresence(req, {
    userId: user.id,
    role: user.role,
    ip,
    userAgent,
    ownerId: loginOwnerId,
  });

  const token = createToken(user.id, user.sessionVersion);
  const includeAccessToken = requestWantsNativeSessionToken(req);
  const linkedRoles = resolveLinkedWorkspaceRoles(user);
  const res = NextResponse.json({
    success: true,
    role: user.role,
    redirectTo,
    needsEmailVerification,
    tenantName: user.tenant?.name ?? null,
    ownerName: user.salonOwner?.name ?? null,
    ...(linkedRoles.length > 1 ? { availableRoles: linkedRoles } : {}),
    ...(includeAccessToken ? { accessToken: token } : {}),
  });

  res.cookies.set("token", token, authSessionCookieOptions(req, { maxAge: COOKIE_MAX_AGE_SEC }));
  return res;
}
