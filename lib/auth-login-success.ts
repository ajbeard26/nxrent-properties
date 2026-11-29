import "server-only";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createToken } from "@/lib/auth";
import { authSessionCookieOptions } from "@/lib/auth-cookie";
import { getOwnerAccessContext } from "@/lib/owner-permissions";
import { ownerPrimaryNeedsEmailVerification } from "@/lib/owner-email-verification";
import { requestWantsNativeSessionToken } from "@/lib/mobile-native-auth";
import { createTrustedDeviceCookie, isDeviceTrustValid } from "@/lib/device-trust";
import type { Prisma, UserRole } from "@/generated/prisma/client";
import { geoFromRequest } from "@/lib/request-geo";
import { emitLoginAnomalyNotifications, uaFingerprint } from "@/lib/login-security-alerts";
import { ingestAuthSecuritySignal } from "@/lib/behavior-security";
import { resolveLinkedWorkspaceRoles } from "@/lib/tenant-portal-access";
import { normalizeBannedIp } from "@/lib/banned-ip";

export const LOGIN_SESSION_USER_INCLUDE = {
  tenant: {
    include: {
      location: { select: { ownerId: true } },
      suite: {
        include: {
          location: {
            include: {
              owner: { select: { id: true } },
            },
          },
        },
      },
    },
  },
  salonOwner: true,
} satisfies Prisma.UserInclude;

export type LoginSessionUser = Prisma.UserGetPayload<{ include: typeof LOGIN_SESSION_USER_INCLUDE }>;

const COOKIE_MAX_AGE_SEC = 7 * 24 * 60 * 60;

export async function loadUserForLoginSession(userId: string): Promise<LoginSessionUser | null> {
  return prisma.user.findUnique({
    where: { id: userId },
    include: LOGIN_SESSION_USER_INCLUDE,
  });
}

export async function resolveLoginRedirectTo(user: LoginSessionUser): Promise<string> {
  if (user.role === "OWNER" && user.salonOwner?.closureReason === "VOLUNTARY_OWNER_REQUESTED") return "/settings?tab=account&section=close";
  if (user.role === "OWNER" && (!user.salonOwner || user.salonOwner.closureReason === "PERMANENT_OWNER_REQUESTED")) return "/returning-customer";
  if (
    await ownerPrimaryNeedsEmailVerification({
      id: user.id,
      role: user.role,
      ownerEmailVerifiedAt: user.ownerEmailVerifiedAt,
      salonOwner: user.salonOwner ? { userId: user.salonOwner.userId } : null,
    })
  ) {
    return "/verify-email";
  }

  let redirectTo = user.role === "TENANT" ? "/portal" : user.role === "ADMIN" ? "/admin" : "/dashboard";

  if (user.role === "OWNER") {
    const ownerCtx = await getOwnerAccessContext({
      id: user.id,
      role: user.role,
      salonOwner: user.salonOwner
        ? {
            id: user.salonOwner.id,
            selectedPlan: user.salonOwner.selectedPlan,
            workspaceStanding: user.salonOwner.workspaceStanding,
            workspaceStandingNote: user.salonOwner.workspaceStandingNote,
          }
        : null,
    });
    if (ownerCtx?.workspaceStanding === "SUSPENDED") {
      redirectTo = "/workspace-suspended";
    } else if (ownerCtx?.workspaceStanding === "PAYMENT_REQUIRED") {
      redirectTo = "/account-status";
    }
  }
  return redirectTo;
}

/** Updates last successful sign-in geo/UA snapshot, optional last-seen for portal roles, and emits anomaly notifications. */
export async function recordSuccessfulLoginPresence(
  req: Request,
  opts: { userId: string; role: UserRole; ip: string; userAgent: string | null; ownerId?: string | null },
): Promise<void> {
  const geo = geoFromRequest(req);
  const uaHash = uaFingerprint(opts.userAgent);
  const ipShort = normalizeBannedIp(opts.ip);
  const trustedDevice = await isDeviceTrustValid(req, opts.userId).catch(() => false);

  const prior = await prisma.user.findUnique({
    where: { id: opts.userId },
    select: {
      lastSecurityLoginAt: true,
      lastSecurityLoginIp: true,
      lastSecurityLoginCountry: true,
      lastSecurityLoginRegion: true,
      lastSecurityLoginUaHash: true,
    },
  });

  const at = new Date();
  const newDevice =
    Boolean(uaHash && prior?.lastSecurityLoginUaHash && uaHash !== prior.lastSecurityLoginUaHash) &&
    !trustedDevice;

  void emitLoginAnomalyNotifications({
    userId: opts.userId,
    prior,
    now: {
      ip: ipShort ?? opts.ip.slice(0, 64),
      country: geo.country,
      region: geo.region,
      uaHash,
      userAgent: opts.userAgent,
      at,
      trustedDevice,
    },
    ownerId: opts.ownerId,
  }).catch(() => {});

  void prisma.user
    .findUnique({ where: { id: opts.userId }, select: { email: true } })
    .then((u) =>
      ingestAuthSecuritySignal({
        kind: newDevice ? "new_device_signin" : "login_success",
        userId: opts.userId,
        ownerId: opts.ownerId,
        email: u?.email,
        ip: ipShort ?? opts.ip,
        userAgent: opts.userAgent,
        uaHash,
        summary: newDevice ? "Successful sign-in from a first-seen device" : "Successful sign-in",
        occurredAt: at,
        firstSeenDevice: newDevice,
      }),
    )
    .catch(() => {});

  const data: Prisma.UserUpdateInput = {
    lastSecurityLoginAt: new Date(),
    lastSecurityLoginCountry: geo.country,
    lastSecurityLoginRegion: geo.region,
    lastSecurityLoginUaHash: uaHash,
    ...(ipShort ? { lastSecurityLoginIp: ipShort } : {}),
  };
  if (opts.role === "OWNER" || opts.role === "TENANT") {
    data.lastSeenAt = new Date();
    data.lastSeenUserAgent = opts.userAgent;
    if (ipShort) data.lastSeenIp = ipShort;
  }

  await prisma.user.update({
    where: { id: opts.userId },
    data,
  });
}

export async function completeLoginSessionResponse(
  req: Request,
  user: LoginSessionUser,
  opts: { ip: string; userAgent: string | null; rememberDevice?: boolean },
): Promise<NextResponse> {
  const redirectTo = await resolveLoginRedirectTo(user);

  const needsEmailVerification = await ownerPrimaryNeedsEmailVerification({
    id: user.id,
    role: user.role,
    ownerEmailVerifiedAt: user.ownerEmailVerifiedAt,
    salonOwner: user.salonOwner ? { userId: user.salonOwner.userId } : null,
  });

  const ownerId = user.salonOwner?.id ?? user.tenant?.location?.ownerId ?? null;
  await recordSuccessfulLoginPresence(req, {
    userId: user.id,
    role: user.role,
    ip: opts.ip,
    userAgent: opts.userAgent,
    ownerId,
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

  if (opts.rememberDevice) {
    const trust = await createTrustedDeviceCookie(req, user.id);
    res.cookies.set(trust.name, trust.value, trust.options);
  }

  return res;
}
