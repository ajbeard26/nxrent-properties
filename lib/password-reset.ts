import crypto from "crypto";
import { prisma } from "@/lib/prisma";

export const PASSWORD_RESET_EXPIRY_MS = 60 * 60 * 1000;
/** Longer window for “this wasn’t me” links from login security alerts. */
export const SECURITY_RECOVERY_EXPIRY_MS = 24 * 60 * 60 * 1000;
export const PASSWORD_RESET_RESEND_COOLDOWN_MS = 90 * 1000;

function hashResetToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function generatePasswordResetToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export async function assignPasswordResetToken(
  userId: string,
  expiryMs: number = PASSWORD_RESET_EXPIRY_MS,
): Promise<string> {
  const token = generatePasswordResetToken();
  const now = new Date();
  const ttl = Number.isFinite(expiryMs) && expiryMs > 0 ? expiryMs : PASSWORD_RESET_EXPIRY_MS;
  const expiresAt = new Date(now.getTime() + ttl);

  await prisma.user.update({
    where: { id: userId },
    data: {
      passwordResetTokenHash: hashResetToken(token),
      passwordResetExpiresAt: expiresAt,
      passwordResetSentAt: now,
    },
  });

  return token;
}

export async function findUserByPasswordResetToken(token: string) {
  return prisma.user.findUnique({
    where: { passwordResetTokenHash: hashResetToken(token) },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      isActive: true,
      passwordResetExpiresAt: true,
    },
  });
}

export async function clearPasswordResetToken(userId: string): Promise<void> {
  await prisma.user.update({
    where: { id: userId },
    data: {
      passwordResetTokenHash: null,
      passwordResetExpiresAt: null,
      passwordResetSentAt: null,
    },
  });
}

export function passwordResetTokenExpired(expiresAt: Date | null | undefined): boolean {
  return !expiresAt || expiresAt.getTime() < Date.now();
}
