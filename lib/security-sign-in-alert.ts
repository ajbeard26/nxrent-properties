import "server-only";
import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { formatSecurityWhen, maskAccountEmail } from "@/lib/security-sign-in-alert-format";

export { formatSecurityWhen, maskAccountEmail } from "@/lib/security-sign-in-alert-format";

export const SECURITY_SIGN_IN_ALERT_EXPIRY_MS = 24 * 60 * 60 * 1000;
export const SECURITY_SIGN_IN_ALERT_DEDUPE_MS = 6 * 60 * 60 * 1000;

export type SecuritySignInAlertKind = "device" | "country" | "region" | "network";

export type SecuritySignInAlertPublic = {
  id: string;
  accountEmailMasked: string;
  signedInAt: string;
  timeZone: string | null;
  whenLabel: string;
  deviceLabel: string;
  osLabel: string;
  locationLabel: string;
  ipMasked: string;
  kind: string;
  hasPassword: boolean;
  hasGoogle: boolean;
  expiresAt: string;
};

function hashAlertToken(token: string): string {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

export async function recentSignInAlertExists(opts: {
  userId: string;
  uaHash: string | null;
  kind: SecuritySignInAlertKind;
}): Promise<boolean> {
  const since = new Date(Date.now() - SECURITY_SIGN_IN_ALERT_DEDUPE_MS);
  const where = opts.uaHash
    ? { userId: opts.userId, uaHash: opts.uaHash, createdAt: { gte: since } }
    : { userId: opts.userId, kind: opts.kind, createdAt: { gte: since } };
  const existing = await prisma.securitySignInAlert.findFirst({
    where,
    select: { id: true },
  });
  return Boolean(existing);
}

export async function createSecuritySignInAlert(input: {
  userId: string;
  accountEmail: string;
  signedInAt: Date;
  timeZone?: string | null;
  deviceLabel?: string | null;
  osLabel?: string | null;
  locationLabel?: string | null;
  ipMasked?: string | null;
  uaHash?: string | null;
  kind: SecuritySignInAlertKind;
}): Promise<{ token: string; alertId: string }> {
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SECURITY_SIGN_IN_ALERT_EXPIRY_MS);
  const row = await prisma.securitySignInAlert.create({
    data: {
      userId: input.userId,
      tokenHash: hashAlertToken(token),
      purpose: "login_alert_recovery",
      expiresAt,
      accountEmail: input.accountEmail.trim().slice(0, 320),
      signedInAt: input.signedInAt,
      timeZone: input.timeZone?.trim().slice(0, 64) || null,
      deviceLabel: input.deviceLabel?.trim().slice(0, 80) || null,
      osLabel: input.osLabel?.trim().slice(0, 80) || null,
      locationLabel: input.locationLabel?.trim().slice(0, 120) || null,
      ipMasked: input.ipMasked?.trim().slice(0, 64) || null,
      uaHash: input.uaHash?.trim().slice(0, 64) || null,
      kind: input.kind,
    },
    select: { id: true },
  });
  return { token, alertId: row.id };
}

export async function findSecuritySignInAlertByToken(token: string) {
  const trimmed = token.trim();
  if (!trimmed) return null;
  return prisma.securitySignInAlert.findUnique({
    where: { tokenHash: hashAlertToken(trimmed) },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          isActive: true,
          password: true,
          googleSub: true,
          role: true,
        },
      },
    },
  });
}

export function securitySignInAlertStatus(
  alert: { expiresAt: Date; consumedAt: Date | null; user: { isActive: boolean } } | null,
): "ok" | "invalid" | "expired" | "used" {
  if (!alert || !alert.user.isActive) return "invalid";
  if (alert.consumedAt) return "used";
  if (alert.expiresAt.getTime() < Date.now()) return "expired";
  return "ok";
}

export function toPublicSecuritySignInAlert(
  alert: {
    id: string;
    accountEmail: string;
    signedInAt: Date;
    timeZone: string | null;
    deviceLabel: string | null;
    osLabel: string | null;
    locationLabel: string | null;
    ipMasked: string | null;
    kind: string;
    expiresAt: Date;
    user: { password: string | null; googleSub: string | null };
  },
): SecuritySignInAlertPublic {
  return {
    id: alert.id,
    accountEmailMasked: maskAccountEmail(alert.accountEmail),
    signedInAt: alert.signedInAt.toISOString(),
    timeZone: alert.timeZone,
    whenLabel: formatSecurityWhen(alert.signedInAt, alert.timeZone),
    deviceLabel: alert.deviceLabel?.trim() || "Unavailable",
    osLabel: alert.osLabel?.trim() || "Unavailable",
    locationLabel: alert.locationLabel?.trim() || "Unavailable",
    ipMasked: alert.ipMasked?.trim() || "Unavailable",
    kind: alert.kind,
    hasPassword: Boolean(alert.user.password),
    hasGoogle: Boolean(alert.user.googleSub),
    expiresAt: alert.expiresAt.toISOString(),
  };
}

export async function consumeSecuritySignInAlert(alertId: string, userId: string): Promise<void> {
  await prisma.securitySignInAlert.updateMany({
    where: { id: alertId, userId, consumedAt: null },
    data: { consumedAt: new Date() },
  });
}
