import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { LOGIN_SESSION_USER_INCLUDE, type LoginSessionUser } from "@/lib/auth-login-success";
import { googleEmailLookupVariants } from "@/lib/google-consumer-email";
import { emailsMatchForGoogleAccount } from "@/lib/google-consumer-email";

type TenantGoogleClaims = {
  sub: string;
  email?: string;
  name?: string;
  given_name?: string;
  family_name?: string;
};

type TenantGoogleSignInFailure =
  | "no_user"
  | "email_mismatch"
  | "sub_taken"
  | "already_linked_other";

type TenantGoogleSignInResult =
  | { ok: true; user: LoginSessionUser }
  | { ok: false; reason: TenantGoogleSignInFailure };

export {  shouldUseGooglePortalSignIn } from "@/lib/google-consumer-email";

function displayNameFromClaims(claims: TenantGoogleClaims): string {
  const n = claims.name?.trim();
  if (n) return n;
  const g = claims.given_name?.trim() || "";
  const f = claims.family_name?.trim() || "";
  const joined = `${g} ${f}`.trim();
  if (joined) return joined;
  const e = claims.email?.split("@")[0]?.trim();
  return e || "Renter";
}

function emailsMatchForGooglePortal(storedEmail: string, googleEmail: string): boolean {
  return emailsMatchForGoogleAccount(storedEmail, googleEmail);
}

function isPortalEligibleUser(user: LoginSessionUser | null | undefined): user is LoginSessionUser {
  if (!user?.tenant) return false;
  if (!user.isActive) return false;
  if (user.tenant.status === "INACTIVE") return false;
  return user.role === "TENANT" || user.role === "OWNER";
}

async function loadPortalLoginUser(userId: string): Promise<LoginSessionUser | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: LOGIN_SESSION_USER_INCLUDE,
  });
  return isPortalEligibleUser(user) ? user : null;
}

async function findTenantUserByEmailVariants(
  normalizedEmail: string,
): Promise<LoginSessionUser | null> {
  for (const variant of googleEmailLookupVariants(normalizedEmail)) {
    const byEmail = await prisma.user.findUnique({
      where: { email: variant },
      include: LOGIN_SESSION_USER_INCLUDE,
    });
    if (isPortalEligibleUser(byEmail)) {
      return byEmail;
    }
  }

  for (const variant of googleEmailLookupVariants(normalizedEmail)) {
    const tenantRow = await prisma.tenant.findFirst({
      where: {
        email: variant,
        userId: { not: null },
        status: { not: "INACTIVE" },
      },
      select: { userId: true },
    });
    if (!tenantRow?.userId) continue;
    const byTenant = await loadPortalLoginUser(tenantRow.userId);
    if (byTenant) return byTenant;
  }

  return null;
}

async function applyTenantGoogleLink(
  user: LoginSessionUser,
  claims: TenantGoogleClaims,
): Promise<{ ok: true; user: LoginSessionUser } | { ok: false; reason: TenantGoogleSignInFailure }> {
  if (!user.tenant) return { ok: false, reason: "no_user" };
  if (user.googleSub && user.googleSub !== claims.sub) {
    return { ok: false, reason: "already_linked_other" };
  }

  const updates: Prisma.UserUpdateInput = {};
  if (!user.googleSub) {
    const subTaken = await prisma.user.findFirst({
      where: { googleSub: claims.sub, NOT: { id: user.id } },
      select: { id: true },
    });
    if (subTaken) return { ok: false, reason: "sub_taken" };
    updates.googleSub = claims.sub;
  }

  const displayName = displayNameFromClaims(claims);
  if (displayName && displayName !== user.name) updates.name = displayName;

  const normalizedEmail = claims.email?.trim().toLowerCase();
  if (
    normalizedEmail &&
    user.email !== normalizedEmail &&
    emailsMatchForGooglePortal(user.email, normalizedEmail)
  ) {
    const emailTaken = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });
    if (!emailTaken || emailTaken.id === user.id) {
      updates.email = normalizedEmail;
    }
  }

  if (Object.keys(updates).length === 0) {
    return { ok: true, user };
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: updates,
    include: LOGIN_SESSION_USER_INCLUDE,
  });
  if (!isPortalEligibleUser(updated)) {
    return { ok: false, reason: "no_user" };
  }
  return { ok: true, user: updated };
}

/**
 * Sign in an existing renter portal user via Google (by googleSub or profile email).
 * Links googleSub on first successful Google sign-in.
 */
export async function signInTenantWithGoogleDetailed(
  claims: TenantGoogleClaims,
): Promise<TenantGoogleSignInResult> {
  const normalizedEmail = claims.email?.trim().toLowerCase();

  let user = await prisma.user.findFirst({
    where: { googleSub: claims.sub, isActive: true },
    include: LOGIN_SESSION_USER_INCLUDE,
  });
  if (!isPortalEligibleUser(user)) user = null;

  // Prefer pure TENANT matches for googleSub when an OWNER also somehow shares the same sub
  // (should not happen — googleSub is unique). Email lookup may return OWNER+tenant dual access.
  if (!user && normalizedEmail) {
    user = await findTenantUserByEmailVariants(normalizedEmail);
  }

  if (!user?.tenant) {
    return { ok: false, reason: "no_user" };
  }

  if (normalizedEmail && user.email && !emailsMatchForGooglePortal(user.email, normalizedEmail)) {
    return { ok: false, reason: "email_mismatch" };
  }

  return applyTenantGoogleLink(user, claims);
}

/** Back-compat: null when sign-in cannot complete. */
export async function signInTenantWithGoogle(
  claims: TenantGoogleClaims,
): Promise<LoginSessionUser | null> {
  const result = await signInTenantWithGoogleDetailed(claims);
  return result.ok ? result.user : null;
}

/**
 * Link Google to the currently signed-in portal user (Account → Security).
 * Email on the Google account must match the portal login email (Gmail aliases OK).
 */
export async function linkLoggedInTenantWithGoogle(
  userId: string,
  claims: TenantGoogleClaims,
): Promise<TenantGoogleSignInResult> {
  const user = await loadPortalLoginUser(userId);
  if (!user) return { ok: false, reason: "no_user" };

  const normalizedEmail = claims.email?.trim().toLowerCase();
  if (!normalizedEmail) return { ok: false, reason: "email_mismatch" };
  if (!emailsMatchForGooglePortal(user.email, normalizedEmail)) {
    return { ok: false, reason: "email_mismatch" };
  }

  return applyTenantGoogleLink(user, claims);
}
