import "server-only";
import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { authSessionCookieOptions } from "@/lib/auth-cookie";
import { getCookieFromRequest } from "@/lib/request-cookies";

export const DEVICE_TRUST_COOKIE = "nxrent_device";
const DEVICE_TRUST_MAX_AGE_SEC = 30 * 24 * 60 * 60;

function hashDeviceTokenSecret(secret: string) {
  return crypto.createHash("sha256").update(secret, "utf8").digest("hex");
}

function parseDeviceCookieValue(raw: string): { id: string; secret: string } | null {
  const idx = raw.indexOf(".");
  if (idx <= 0) return null;
  const id = raw.slice(0, idx);
  const secret = raw.slice(idx + 1);
  if (!id || !secret || id.length > 36 || secret.length < 16) return null;
  return { id, secret };
}

export async function getCurrentTrustedDeviceId(req: Request, userId: string): Promise<string | null> {
  const raw = getCookieFromRequest(req, DEVICE_TRUST_COOKIE);
  if (!raw) return null;
  const parsed = parseDeviceCookieValue(raw);
  if (!parsed) return null;
  const now = new Date();
  const row = await prisma.userTrustedDevice.findFirst({
    where: { id: parsed.id, userId, expiresAt: { gt: now } },
    select: { id: true, tokenHash: true },
  });
  if (!row || row.tokenHash !== hashDeviceTokenSecret(parsed.secret)) return null;
  return row.id;
}

export async function purgeExpiredTrustedDevices(userId: string) {
  await prisma.userTrustedDevice.deleteMany({
    where: { userId, expiresAt: { lte: new Date() } },
  });
}

export async function isDeviceTrustValid(req: Request, userId: string): Promise<boolean> {
  const raw = getCookieFromRequest(req, DEVICE_TRUST_COOKIE);
  if (!raw) return false;
  const parsed = parseDeviceCookieValue(raw);
  if (!parsed) return false;
  const now = new Date();
  const row = await prisma.userTrustedDevice.findFirst({
    where: { id: parsed.id, userId, expiresAt: { gt: now } },
  });
  if (!row) return false;
  if (row.tokenHash !== hashDeviceTokenSecret(parsed.secret)) return false;
  void prisma.userTrustedDevice
    .update({ where: { id: row.id }, data: { lastUsedAt: now } })
    .catch(() => {});
  return true;
}

/** Creates a remembered device row and returns cookie `name=value` pieces (caller sets on response). */
export async function createTrustedDeviceCookie(req: Request, userId: string) {
  const deviceSecret = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashDeviceTokenSecret(deviceSecret);
  const expiresAt = new Date(Date.now() + DEVICE_TRUST_MAX_AGE_SEC * 1000);
  const userAgent = req.headers.get("user-agent")?.slice(0, 512) ?? null;
  const row = await prisma.userTrustedDevice.create({
    data: { userId, tokenHash, expiresAt, userAgent },
  });
  const value = `${row.id}.${deviceSecret}`;
  return {
    name: DEVICE_TRUST_COOKIE,
    value,
    options: authSessionCookieOptions(req, { maxAge: DEVICE_TRUST_MAX_AGE_SEC }),
  };
}
