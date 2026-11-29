import "server-only";

import type { PlanTier } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { ensureInviteCode } from "@/lib/referral-invite-code";
import {
  provisionOwnerWorkspaceForUser,
} from "@/lib/provision-owner-workspace";
import { findPendingTeamInviteForEmail } from "@/lib/team-invite-google-auth";
import {
  FOUNDING_LIMIT,
  countFoundingClaimedOwners,
} from "@/lib/founding-spots";
import { isFoundingOfferBlocked } from "@/lib/founding-offer-block";
import { markPublicLeadWonForOwnerSignup } from "@/lib/owner-signup-sales-attribution";
import { assertSignupEmailDeliverable, SignupEmailRejected } from "@/lib/signup-email-guard";
import { isTrustedMailDomain } from "@/lib/signup-email-policy";
import { isRateLimited } from "@/lib/rate-limit";

function planFromParam(plan: string | undefined): PlanTier {
  const p = (plan || "growth").toLowerCase();
  if (p === "solo") return "SOLO";
  if (p === "scale") return "SCALE";
  return "GROWTH";
}

function displayNameFromClaims(claims: {
  name?: string;
  given_name?: string;
  family_name?: string;
  email?: string;
}) {
  const n = claims.name?.trim();
  if (n) return n;
  const g = claims.given_name?.trim() || "";
  const f = claims.family_name?.trim() || "";
  const joined = `${g} ${f}`.trim();
  if (joined) return joined;
  const e = claims.email?.split("@")[0]?.trim();
  return e || "Salon owner";
}

export type GoogleSignupClaims = {
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  given_name?: string;
  family_name?: string;
};

/**
 * Creates owner + user + default location for a new Google signup.
 * Upgrades an existing renter login when the same email has no owner workspace yet.
 * Does not set session cookie or send email (caller handles).
 */
export async function provisionNewOwnerFromGoogle(
  claims: GoogleSignupClaims,
  planParam: string | undefined,
  intervalParam?: string | undefined,
  locale?: {
    country?: string;
    timeZone?: string;
  },
) {
  const emailRaw = claims.email?.trim().toLowerCase();
  if (!emailRaw) {
    throw new Error("Google did not return an email for this account.");
  }

  if (await findPendingTeamInviteForEmail(emailRaw)) {
    throw new Error("TEAM_INVITE_PENDING");
  }

  const selectedPlan = planFromParam(planParam);
  const ownerName = displayNameFromClaims(claims);
  const pendingSalonLabel = "My salon";

  const [existingUser, existingOwner, currentUsers] = await Promise.all([
    prisma.user.findUnique({
      where: { email: emailRaw },
      include: {
        tenant: { select: { id: true } },
        salonOwner: { select: { id: true } },
      },
    }),
    prisma.salonOwner.findUnique({ where: { email: emailRaw } }),
    countFoundingClaimedOwners(),
  ]);

  if (existingOwner && !existingUser?.salonOwner) {
    throw new Error("OWNER_EMAIL_EXISTS");
  }

  if (existingUser?.salonOwner) {
    if (existingUser.googleSub === claims.sub) {
      throw new Error("USE_LOGIN");
    }
    throw new Error("EMAIL_GOOGLE_CONFLICT");
  }

  const foundingBlocked = await isFoundingOfferBlocked(emailRaw);
  // Only claim founding when Google already verified the email; otherwise claim on PIN verify.
  const foundingApplied =
    !foundingBlocked && currentUsers < FOUNDING_LIMIT && Boolean(claims.email_verified);

  if (existingUser?.role === "TENANT" && existingUser.tenant) {
    throw new Error("TENANT_USE_PORTAL");
  }

  if (existingUser) {
    if (existingUser.googleSub === claims.sub) {
      throw new Error("USE_LOGIN");
    }
    if (!existingUser.googleSub) {
      throw new Error("EMAIL_PASSWORD_EXISTS");
    }
    throw new Error("EMAIL_GOOGLE_CONFLICT");
  }

  const emailGuard = await assertSignupEmailDeliverable(emailRaw);
  if (!emailGuard.ok) {
    throw new SignupEmailRejected(emailGuard.code, emailGuard.error);
  }
  if (!isTrustedMailDomain(emailGuard.domain)) {
    if (await isRateLimited(`register:domain:${emailGuard.domain}`, 5, 24 * 60 * 60 * 1000)) {
      throw new SignupEmailRejected(
        "DOMAIN_RATE_LIMITED",
        "Too many new accounts from this email domain. Use a different address or try again tomorrow.",
      );
    }
  }

  const { user, owner } = await prisma.$transaction(async (tx) => {
    const createdUser = await tx.user.create({
      data: {
        email: emailRaw,
        password: null,
        name: ownerName,
        role: "OWNER",
        googleSub: claims.sub,
        // Activated when Google reports email_verified (callback/native-token);
        // otherwise assignOwnerVerificationCode sets PENDING_EMAIL_VERIFICATION.
        signupStatus: claims.email_verified ? "ACTIVE" : "PENDING_EMAIL_VERIFICATION",
        ...(claims.email_verified ? { ownerEmailVerifiedAt: new Date() } : {}),
      },
    });

    const { owner: createdOwner } = await provisionOwnerWorkspaceForUser(tx, {
      userId: createdUser.id,
      email: emailRaw,
      ownerName,
      salonName: pendingSalonLabel,
      selectedPlan,
      billingInterval: intervalParam,
      foundingApplied,
      country: locale?.country,
      timeZone: locale?.timeZone,
    });

    await tx.salonOwner.update({
      where: { id: createdOwner.id },
      data: {
        onboardingCompleted: false,
        googleSignupStartedAt: new Date(),
      },
    });

    return { user: createdUser, owner: createdOwner };
  });

  await ensureInviteCode(owner.id);

  void markPublicLeadWonForOwnerSignup({ email: emailRaw, ownerId: owner.id }).catch(() => null);

  return {
    user,
    owner,
    foundingApplied,
    ownerCountAfterCreate: currentUsers + 1,
    upgradedFromRenter: false as const,
  };
}
