import "server-only";

import { prisma } from "@/lib/prisma";
import {
  emailsMatchForGoogleAccount,
  googleEmailLookupVariants,
} from "@/lib/google-consumer-email";
import { findUserByEmailVariants } from "@/lib/user-by-email";
import type { GoogleSignupClaims } from "@/lib/owner-google-signup";

const ORPHAN_GOOGLE_SALON_NAMES = new Set(["my salon", ""]);

export function isOrphanGoogleSignupSalon(owner: {
  onboardingCompleted: boolean;
  salonName: string | null;
  googleSignupStartedAt?: Date | null;
}): boolean {
  if (owner.onboardingCompleted) return false;
  const name = (owner.salonName ?? "").trim().toLowerCase();
  return ORPHAN_GOOGLE_SALON_NAMES.has(name) || Boolean(owner.googleSignupStartedAt);
}

/** Remove an accidental solo workspace created during Google signup when a team invite is pending. */
export async function discardOrphanGoogleOwnerWorkspace(userId: string, ownerId: string): Promise<boolean> {
  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: {
      userId: true,
      onboardingCompleted: true,
      salonName: true,
      googleSignupStartedAt: true,
      _count: { select: { locations: true } },
    },
  });
  if (!owner || owner.userId !== userId || !isOrphanGoogleSignupSalon(owner)) return false;

  const tenantCount = await prisma.tenant.count({
    where: { location: { ownerId } },
  });
  if (tenantCount > 0) return false;

  await prisma.salonOwner.delete({ where: { id: ownerId } });
  return true;
}

function displayNameFromClaims(claims: GoogleSignupClaims): string | null {
  const n = claims.name?.trim();
  if (n) return n;
  const g = claims.given_name?.trim() || "";
  const f = claims.family_name?.trim() || "";
  const joined = `${g} ${f}`.trim();
  if (joined) return joined;
  const e = claims.email?.split("@")[0]?.trim();
  return e || null;
}

/** Latest open team invite for this Google email (Gmail alias–safe). */
export async function findPendingTeamInviteForEmail(email: string) {
  const variants = googleEmailLookupVariants(email);
  if (variants.length === 0) return null;

  const invites = await prisma.ownerTeamInvite.findMany({
    where: {
      acceptedAt: null,
      expiresAt: { gt: new Date() },
      OR: variants.map((variant) => ({ email: variant })),
    },
    orderBy: { createdAt: "desc" },
    take: 25,
  });

  return invites.find((invite) => emailsMatchForGoogleAccount(invite.email, email)) ?? null;
}

/**
 * When Google sign-in has no existing user, create a staff login for a pending team invite.
 * Team membership is attached when the invite is accepted on /team/accept.
 */
async function provisionStaffUserFromGoogleInvite(
  claims: GoogleSignupClaims,
): Promise<{ userId: string; sessionVersion: number; inviteToken: string } | null> {
  const email = claims.email?.trim().toLowerCase();
  if (!email || !claims.sub?.trim()) return null;

  const invite = await findPendingTeamInviteForEmail(email);
  if (!invite) return null;

  const existing = await findUserByEmailVariants(email, {
    select: {
      id: true,
      googleSub: true,
      salonOwner: { select: { userId: true } },
      tenant: { select: { id: true } },
    },
  });
  if (existing) return null;

  const user = await prisma.user.create({
    data: {
      email,
      role: "OWNER",
      name: displayNameFromClaims(claims),
      googleSub: claims.sub.trim(),
      password: null,
      ...(claims.email_verified ? { ownerEmailVerifiedAt: new Date() } : {}),
    },
    select: { id: true, sessionVersion: true },
  });

  return {
    userId: user.id,
    sessionVersion: user.sessionVersion,
    inviteToken: invite.token,
  };
}

/** Existing login with no workspace yet — send them to accept a matching pending invite. */
const teamInviteUserSelect = {
  id: true,
  sessionVersion: true,
  email: true,
  googleSub: true,
  role: true,
  salonOwner: {
    select: {
      id: true,
      userId: true,
      onboardingCompleted: true,
      salonName: true,
      googleSignupStartedAt: true,
    },
  },
  tenant: { select: { id: true } },
} as const;

/**
 * Pending team invite takes priority over solo Google owner signup.
 * Used from both login and register Google OAuth entry points.
 */
export async function tryTeamInviteGoogleSignIn(
  claims: GoogleSignupClaims,
): Promise<{ userId: string; sessionVersion: number; inviteToken: string } | null> {
  const email = claims.email?.trim().toLowerCase();
  const googleSub = claims.sub?.trim();
  if (!email || !googleSub) return null;

  const invite = await findPendingTeamInviteForEmail(email);
  if (!invite) return null;

  const user =
    (await prisma.user.findFirst({
      where: { googleSub, isActive: true },
      select: teamInviteUserSelect,
    })) ??
    (await findUserByEmailVariants(email, { select: teamInviteUserSelect }));

  if (!user) {
    return provisionStaffUserFromGoogleInvite(claims);
  }

  if (user.role === "TENANT" && user.tenant) return null;
  if (user.googleSub && user.googleSub !== googleSub) return null;

  if (!user.googleSub) {
    await prisma.user.update({
      where: { id: user.id },
      data: { googleSub },
    });
  }

  if (user.salonOwner?.userId === user.id) {
    await discardOrphanGoogleOwnerWorkspace(user.id, user.salonOwner.id);
  }

  return {
    userId: user.id,
    sessionVersion: user.sessionVersion,
    inviteToken: invite.token,
  };
}
