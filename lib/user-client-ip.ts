import "server-only";

import { prisma } from "@/lib/prisma";
import { clientIpFromRequest } from "@/lib/client-ip";
import { normalizeBannedIp } from "@/lib/banned-ip";

/** Prefer a real client IP suitable for ban/admin display; null if unknown/spoofed junk. */
function storageIpFromRequest(req: Request): string | null {
  return normalizeBannedIp(clientIpFromRequest(req));
}

/**
 * Persist signup / early-session IP on the user so admin can ban before first “login success” path.
 * Skips when the request has no usable IP (e.g. local without proxy headers).
 */
export async function stampUserClientIpFromRequest(
  userId: string,
  req: Request,
  opts?: { alsoSecurityLogin?: boolean },
): Promise<string | null> {
  const ip = storageIpFromRequest(req);
  if (!ip) return null;

  const ua = req.headers.get("user-agent")?.slice(0, 512) ?? null;
  const now = new Date();

  await prisma.user.update({
    where: { id: userId },
    data: {
      lastSeenAt: now,
      lastSeenIp: ip,
      ...(ua ? { lastSeenUserAgent: ua } : {}),
      ...(opts?.alsoSecurityLogin
        ? {
            lastSecurityLoginAt: now,
            lastSecurityLoginIp: ip,
          }
        : {}),
    },
  });

  return ip;
}
