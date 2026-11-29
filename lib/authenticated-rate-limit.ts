import { NextResponse } from "next/server";
import { clientIpFromRequest } from "@/lib/client-ip";
import { isRateLimited } from "@/lib/rate-limit";

/** Returns a 429 response when limited, otherwise null. */
export async function limitAuthenticatedRequest(
  req: Request,
  bucket: string,
  userId: string,
  opts: { perIp: number; perUser: number; windowMs: number },
): Promise<NextResponse | null> {
  const ip = clientIpFromRequest(req);
  if (await isRateLimited(`${bucket}:ip:${ip}`, opts.perIp, opts.windowMs)) {
    return NextResponse.json({ error: "Too many requests. Please wait and try again." }, { status: 429 });
  }
  if (await isRateLimited(`${bucket}:user:${userId}`, opts.perUser, opts.windowMs)) {
    return NextResponse.json({ error: "Too many requests. Please wait and try again." }, { status: 429 });
  }
  return null;
}
