import { clientIpFromRequest } from "@/lib/client-ip";
import { normalizeBannedIp } from "@/lib/banned-ip";
import { prisma } from "@/lib/prisma";
import { getSessionUserLite } from "@/lib/session";
import { NextResponse } from "next/server";

const THROTTLE_MS = 120_000;

/** Throttled touch: admin "last app session" for owners and renters (`User.lastSeenAt`). */
export async function POST(req: Request) {
  const user = await getSessionUserLite();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (user.role !== "OWNER" && user.role !== "TENANT") {
    return NextResponse.json({ ok: true, skipped: true });
  }

  const cutoff = new Date(Date.now() - THROTTLE_MS);
  const ip = normalizeBannedIp(clientIpFromRequest(req));
  const userAgent = req.headers.get("user-agent")?.slice(0, 512) ?? null;
  await prisma.user.updateMany({
    where: {
      id: user.id,
      OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: cutoff } }],
    },
    data: {
      lastSeenAt: new Date(),
      // Never clear a known signup/login IP when this request has no usable address.
      ...(ip ? { lastSeenIp: ip } : {}),
      lastSeenUserAgent: userAgent,
    },
  });

  return NextResponse.json({ ok: true });
}
