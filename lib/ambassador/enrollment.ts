import "server-only";
import type { AmbassadorAchAccountType, AmbassadorPayoutMethodType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAmbassadorProgramConfig } from "@/lib/ambassador/config";
import { encryptAmbassadorSecret, last4Digits } from "@/lib/ambassador/crypto";
import { recordAmbassadorAudit } from "@/lib/ambassador/audit";

export async function applyPayoutSecurityHold(profileId: string) {
  const config = await getAmbassadorProgramConfig();
  const until = new Date(Date.now() + config.payoutDetailChangeHoldHours * 60 * 60 * 1000);
  await prisma.ambassadorProfile.update({
    where: { id: profileId },
    data: { payoutSecurityHoldUntil: until },
  });
  return until;
}

export async function upsertAmbassadorAch(input: {
  profileId: string;
  actorEmail: string;
  accountKind: "INDIVIDUAL" | "BUSINESS";
  legalHolderName: string;
  bankName: string;
  accountType: AmbassadorAchAccountType;
  routingNumber: string;
  accountNumber: string;
  authorizationAccepted: boolean;
}) {
  if (!input.authorizationAccepted) throw new Error("ACH authorization is required");
  const routing = input.routingNumber.replace(/\D/g, "");
  const account = input.accountNumber.replace(/\D/g, "");
  if (routing.length !== 9) throw new Error("Routing number must be 9 digits");
  if (account.length < 4 || account.length > 17) throw new Error("Invalid account number");

  const routingNumberEnc = encryptAmbassadorSecret(routing);
  const accountNumberEnc = encryptAmbassadorSecret(account);

  await prisma.ambassadorPayoutMethodAch.upsert({
    where: { profileId: input.profileId },
    create: {
      profileId: input.profileId,
      accountKind: input.accountKind,
      legalHolderName: input.legalHolderName.trim().slice(0, 160),
      bankName: input.bankName.trim().slice(0, 120),
      accountType: input.accountType,
      routingNumberEnc,
      accountNumberEnc,
      routingLast4: last4Digits(routing),
      accountLast4: last4Digits(account),
      authorizationAcceptedAt: new Date(),
      verificationStatus: "PENDING",
    },
    update: {
      accountKind: input.accountKind,
      legalHolderName: input.legalHolderName.trim().slice(0, 160),
      bankName: input.bankName.trim().slice(0, 120),
      accountType: input.accountType,
      routingNumberEnc,
      accountNumberEnc,
      routingLast4: last4Digits(routing),
      accountLast4: last4Digits(account),
      authorizationAcceptedAt: new Date(),
      verificationStatus: "PENDING",
      verifiedAt: null,
    },
  });

  await prisma.ambassadorProfile.update({
    where: { id: input.profileId },
    data: { preferredPayoutMethod: "ACH" },
  });

  const holdUntil = await applyPayoutSecurityHold(input.profileId);
  await recordAmbassadorAudit({
    profileId: input.profileId,
    actorEmail: input.actorEmail,
    action: "payout_method.ach_updated",
    meta: { holdUntil: holdUntil.toISOString(), accountLast4: last4Digits(account) },
  });
  return { accountLast4: last4Digits(account), routingLast4: last4Digits(routing), holdUntil };
}

export async function upsertAmbassadorCheck(input: {
  profileId: string;
  actorEmail: string;
  legalPayeeName: string;
  businessName?: string | null;
  addressLine1: string;
  addressLine2?: string | null;
  city: string;
  state: string;
  postalCode: string;
  country?: string;
  addressConfirmed: boolean;
}) {
  if (!input.addressConfirmed) throw new Error("Address confirmation is required");

  await prisma.ambassadorPayoutMethodCheck.upsert({
    where: { profileId: input.profileId },
    create: {
      profileId: input.profileId,
      legalPayeeName: input.legalPayeeName.trim().slice(0, 160),
      businessName: input.businessName?.trim().slice(0, 160) || null,
      addressLine1: input.addressLine1.trim().slice(0, 160),
      addressLine2: input.addressLine2?.trim().slice(0, 160) || null,
      city: input.city.trim().slice(0, 80),
      state: input.state.trim().slice(0, 40),
      postalCode: input.postalCode.trim().slice(0, 20),
      country: (input.country || "US").slice(0, 2).toUpperCase(),
      addressConfirmedAt: new Date(),
    },
    update: {
      legalPayeeName: input.legalPayeeName.trim().slice(0, 160),
      businessName: input.businessName?.trim().slice(0, 160) || null,
      addressLine1: input.addressLine1.trim().slice(0, 160),
      addressLine2: input.addressLine2?.trim().slice(0, 160) || null,
      city: input.city.trim().slice(0, 80),
      state: input.state.trim().slice(0, 40),
      postalCode: input.postalCode.trim().slice(0, 20),
      country: (input.country || "US").slice(0, 2).toUpperCase(),
      addressConfirmedAt: new Date(),
    },
  });

  await prisma.ambassadorProfile.update({
    where: { id: input.profileId },
    data: { preferredPayoutMethod: "CHECK" },
  });

  const holdUntil = await applyPayoutSecurityHold(input.profileId);
  await recordAmbassadorAudit({
    profileId: input.profileId,
    actorEmail: input.actorEmail,
    action: "payout_method.check_updated",
    meta: { holdUntil: holdUntil.toISOString() },
  });
  return { holdUntil };
}

export async function setPreferredPayoutMethod(
  profileId: string,
  method: AmbassadorPayoutMethodType,
  actorEmail: string,
) {
  if (method === "ACH") {
    const ach = await prisma.ambassadorPayoutMethodAch.findUnique({ where: { profileId } });
    if (!ach) throw new Error("Enroll ACH before selecting it");
  } else {
    const check = await prisma.ambassadorPayoutMethodCheck.findUnique({ where: { profileId } });
    if (!check) throw new Error("Add a mailing address before selecting paper check");
  }
  await prisma.ambassadorProfile.update({
    where: { id: profileId },
    data: { preferredPayoutMethod: method },
  });
  await recordAmbassadorAudit({
    profileId,
    actorEmail,
    action: "payout_method.preferred_set",
    meta: { method },
  });
}
