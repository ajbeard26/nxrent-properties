import "server-only";
import { prisma } from "@/lib/prisma";
import { normalizeReferralCode } from "@/lib/ambassador/codes";
import { recordAmbassadorAudit } from "@/lib/ambassador/audit";

/** Attribute a new salon owner signup to an ambassador referral code. */
export async function attributeOwnerToAmbassador(input: {
  ownerId: string;
  ownerEmail: string;
  referralCode: string | null | undefined;
}) {
  const code = input.referralCode ? normalizeReferralCode(input.referralCode) : "";
  if (!code) return null;

  const profile = await prisma.ambassadorProfile.findFirst({
    where: {
      referralCode: code,
      status: { in: ["APPROVED", "ACTIVE"] },
    },
    select: { id: true },
  });
  if (!profile) return null;

  const existing = await prisma.ambassadorReferral.findUnique({
    where: { referredOwnerId: input.ownerId },
  });
  if (existing) return existing;

  const row = await prisma.ambassadorReferral.create({
    data: {
      profileId: profile.id,
      referralCode: code,
      referredOwnerId: input.ownerId,
      referredEmail: input.ownerEmail.trim().toLowerCase().slice(0, 320),
      status: "SIGNED_UP",
      signedUpAt: new Date(),
    },
  });
  await recordAmbassadorAudit({
    profileId: profile.id,
    action: "referral.signed_up",
    meta: { ownerId: input.ownerId },
  });
  return row;
}
