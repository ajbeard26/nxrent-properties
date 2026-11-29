import "server-only";
import { prisma } from "@/lib/prisma";
import { generateAmbassadorReferralCode } from "@/lib/ambassador/codes";
import { recordAmbassadorAudit } from "@/lib/ambassador/audit";
import { AMBASSADOR_PROGRAM_TERMS_VERSION } from "@/lib/ambassador/terms";
import { hashPassword } from "@/lib/auth";

export async function submitAmbassadorApplication(input: {
  userId?: string | null;
  email: string;
  password?: string | null;
  fullName: string;
  phone?: string | null;
  companyName?: string | null;
  city?: string | null;
  state?: string | null;
  website?: string | null;
  socialHandles?: string | null;
  experience?: string | null;
  whyJoin?: string | null;
  audienceSize?: string | null;
  primaryChannel?: string | null;
  hearAbout?: string | null;
  preferredPayoutInterest?: string | null;
  termsAccepted?: boolean;
  privacyAccepted?: boolean;
}) {
  const email = input.email.trim().toLowerCase();
  if (!email || !input.fullName.trim()) throw new Error("Name and email are required");
  if (!input.termsAccepted || !input.privacyAccepted) {
    throw new Error("You must agree to the Terms of Service, Privacy Policy, and Ambassador Program terms to apply.");
  }

  let userId = input.userId || null;
  if (!userId) {
    const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) {
      userId = existing.id;
    } else {
      if (!input.password || input.password.length < 8) {
        throw new Error("Create a password (8+ characters) or sign in first");
      }
      const hashed = await hashPassword(input.password);
      const user = await prisma.user.create({
        data: {
          email,
          password: hashed,
          name: input.fullName.trim().slice(0, 120),
          role: "OWNER",
          signupStatus: "ACTIVE",
          ownerEmailVerifiedAt: new Date(),
        },
        select: { id: true },
      });
      userId = user.id;
    }
  }

  const existingProfile = await prisma.ambassadorProfile.findUnique({ where: { userId } });
  if (existingProfile) {
    throw new Error("An ambassador profile already exists for this account");
  }

  let referralCode = generateAmbassadorReferralCode(email);
  for (let i = 0; i < 5; i++) {
    const clash = await prisma.ambassadorProfile.findUnique({ where: { referralCode } });
    if (!clash) break;
    referralCode = generateAmbassadorReferralCode(`${email}-${i}`);
  }

  const acceptedAt = new Date();
  const payoutInterest =
    input.preferredPayoutInterest === "ACH" || input.preferredPayoutInterest === "CHECK"
      ? input.preferredPayoutInterest
      : input.preferredPayoutInterest === "UNSURE"
        ? "UNSURE"
        : null;

  const profile = await prisma.ambassadorProfile.create({
    data: {
      userId,
      status: "APPLIED",
      referralCode,
      displayName: input.fullName.trim().slice(0, 120),
      phone: input.phone?.trim().slice(0, 32) || null,
      application: {
        create: {
          fullName: input.fullName.trim().slice(0, 160),
          email,
          phone: input.phone?.trim().slice(0, 32) || null,
          companyName: input.companyName?.trim().slice(0, 160) || null,
          city: input.city?.trim().slice(0, 80) || null,
          state: input.state?.trim().slice(0, 40) || null,
          website: input.website?.trim().slice(0, 320) || null,
          socialHandles: input.socialHandles?.trim() || null,
          experience: input.experience?.trim() || null,
          whyJoin: input.whyJoin?.trim() || null,
          audienceSize: input.audienceSize?.trim().slice(0, 80) || null,
          primaryChannel: input.primaryChannel?.trim().slice(0, 80) || null,
          hearAbout: input.hearAbout?.trim().slice(0, 160) || null,
          preferredPayoutInterest: payoutInterest,
          termsAcceptedAt: acceptedAt,
          privacyAcceptedAt: acceptedAt,
          termsVersion: AMBASSADOR_PROGRAM_TERMS_VERSION,
          status: "APPLIED",
        },
      },
      taxProfile: { create: {} },
    },
  });

  await recordAmbassadorAudit({
    profileId: profile.id,
    actorEmail: email,
    action: "application.submitted",
    meta: {
      termsVersion: AMBASSADOR_PROGRAM_TERMS_VERSION,
      termsAccepted: true,
      privacyAccepted: true,
    },
  });

  return profile;
}

export async function reviewAmbassadorApplication(input: {
  profileId: string;
  decision: "APPROVED" | "REJECTED" | "UNDER_REVIEW";
  actorEmail: string;
  note?: string;
}) {
  const profile = await prisma.ambassadorProfile.findUnique({
    where: { id: input.profileId },
    include: { application: true },
  });
  if (!profile) throw new Error("Profile not found");

  const status =
    input.decision === "APPROVED" ? "ACTIVE" : input.decision === "REJECTED" ? "REJECTED" : "UNDER_REVIEW";

  await prisma.$transaction([
    prisma.ambassadorProfile.update({
      where: { id: profile.id },
      data: {
        status,
        approvedAt: input.decision === "APPROVED" ? new Date() : profile.approvedAt,
        activatedAt: input.decision === "APPROVED" ? new Date() : profile.activatedAt,
      },
    }),
    ...(profile.application
      ? [
          prisma.ambassadorApplication.update({
            where: { id: profile.application.id },
            data: {
              status: input.decision === "APPROVED" ? "APPROVED" : input.decision,
              reviewNote: input.note?.slice(0, 1000) || null,
              reviewedByEmail: input.actorEmail.slice(0, 320),
              reviewedAt: new Date(),
            },
          }),
        ]
      : []),
  ]);

  await recordAmbassadorAudit({
    profileId: profile.id,
    actorEmail: input.actorEmail,
    action: `application.${input.decision.toLowerCase()}`,
    meta: { note: input.note || null },
  });
}
