import crypto from "crypto";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { isOwnerSignupVerificationEnabled } from "@/lib/platform-policy";
import { SIGNUP_STATUS_ACTIVE, SIGNUP_STATUS_PENDING_EMAIL } from "@/lib/signup-status";
import { claimFoundingDiscountIfEligible } from "@/lib/founding-spots";

const OWNER_VERIFY_EXPIRY_MS = 48 * 60 * 60 * 1000;
export const OWNER_UNVERIFIED_PURGE_MS = 7 * 24 * 60 * 60 * 1000;
export const OWNER_VERIFY_RESEND_COOLDOWN_MS = 90 * 1000;

/** 7-digit numeric code (1000000–9999999). */
function generateOwnerVerifyCode(): string {
  return String(crypto.randomInt(1_000_000, 10_000_000));
}

async function hashOwnerVerifyCode(code: string): Promise<string> {
  return bcrypt.hash(code.replace(/\D/g, ""), 10);
}

export async function compareOwnerVerifyCode(code: string, hash: string | null | undefined): Promise<boolean> {
  if (!hash) return false;
  const digits = code.replace(/\D/g, "");
  if (digits.length < 6 || digits.length > 8) return false;
  return bcrypt.compare(digits, hash);
}

/** Sets pending verification and returns plaintext code for email (not stored). */
export async function assignOwnerVerificationCode(userId: string): Promise<string> {
  const code = generateOwnerVerifyCode();
  const hash = await hashOwnerVerifyCode(code);
  const now = new Date();
  const exp = new Date(now.getTime() + OWNER_VERIFY_EXPIRY_MS);
  await prisma.user.update({
    where: { id: userId },
    data: {
      signupStatus: SIGNUP_STATUS_PENDING_EMAIL,
      ownerEmailVerifiedAt: null,
      ownerVerifyCodeHash: hash,
      ownerVerifyExpiresAt: exp,
      ownerVerifySentAt: now,
    },
  });
  return code;
}

export async function markOwnerEmailVerified(userId: string): Promise<void> {
  await prisma.user.update({
    where: { id: userId },
    data: {
      signupStatus: SIGNUP_STATUS_ACTIVE,
      ownerEmailVerifiedAt: new Date(),
      ownerVerifyCodeHash: null,
      ownerVerifyExpiresAt: null,
      ownerVerifySentAt: null,
    },
  });

  const owner = await prisma.salonOwner.findFirst({
    where: { userId },
    select: { id: true, email: true },
  });
  if (owner) {
    await claimFoundingDiscountIfEligible(owner.id, owner.email);
  }
}

export async function ownerPrimaryNeedsEmailVerification(user: {
  id: string;
  role: string;
  ownerEmailVerifiedAt: Date | null;
  salonOwner: { userId: string | null } | null;
}): Promise<boolean> {
  if (user.role !== "OWNER" || !user.salonOwner?.userId || user.salonOwner.userId !== user.id) return false;
  if (user.ownerEmailVerifiedAt) return false;
  return isOwnerSignupVerificationEnabled();
}

export function normalizeWorkspaceHostname(raw: string): string {
  let s = raw.trim().toLowerCase();
  s = s.replace(/^https?:\/\//, "");
  const slash = s.indexOf("/");
  if (slash >= 0) s = s.slice(0, slash);
  const colon = s.indexOf(":");
  if (colon >= 0) s = s.slice(0, colon);
  return s;
}
