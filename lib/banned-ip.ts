import "server-only";

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { clientIpFromRequest } from "@/lib/client-ip";

/** Normalize client IPs for storage / lookup. Returns null if unusable. */
export function normalizeBannedIp(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value || value === "unknown") return null;

  // Strip IPv4-mapped IPv6 and zone ids
  let ip = value;
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);
  const zone = ip.indexOf("%");
  if (zone >= 0) ip = ip.slice(0, zone);

  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
    const octets = ip.split(".").map((part) => Number(part));
    if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    return octets.join(".");
  }

  if (ip.includes(":")) {
    return ip.toLowerCase();
  }

  return null;
}

async function findActiveBannedIp(raw: string | null | undefined) {
  const ip = normalizeBannedIp(raw);
  if (!ip) return null;

  const row = await prisma.bannedIp.findUnique({
    where: { ip },
    select: {
      id: true,
      ip: true,
      reason: true,
      expiresAt: true,
    },
  });
  if (!row) return null;
  if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
    await prisma.bannedIp.delete({ where: { id: row.id } }).catch(() => {});
    return null;
  }
  return row;
}

/** Block auth / signup when the request IP is on the staff blocklist. */
export async function bannedIpGateResponse(req: Request): Promise<NextResponse | null> {
  const hit = await findActiveBannedIp(clientIpFromRequest(req));
  if (!hit) return null;
  return NextResponse.json(
    {
      success: false,
      error: "Access from this network is blocked. Contact support if you believe this is a mistake.",
      code: "IP_BANNED",
    },
    { status: 403 },
  );
}

/** True when the request IP is currently banned (for redirect-style handlers). */
export async function requestIpIsBanned(req: Request): Promise<boolean> {
  return Boolean(await findActiveBannedIp(clientIpFromRequest(req)));
}

/**
 * Revoke sessions for accounts last seen on this IP so a ban takes effect immediately.
 * Scoped to non-admin users.
 */
export async function revokeSessionsForBannedIp(raw: string | null | undefined): Promise<number> {
  const ip = normalizeBannedIp(raw);
  if (!ip) return 0;

  const result = await prisma.user.updateMany({
    where: {
      role: { not: "ADMIN" },
      OR: [{ lastSeenIp: ip }, { lastSecurityLoginIp: ip }],
    },
    data: {
      sessionVersion: { increment: 1 },
    },
  });
  return result.count;
}
