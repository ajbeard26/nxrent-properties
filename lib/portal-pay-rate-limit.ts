import { NextResponse } from "next/server";
import { limitAuthenticatedRequest } from "@/lib/authenticated-rate-limit";

const PAY_WINDOW_MS = 15 * 60 * 1000;

export async function limitPortalPayRequest(
  req: Request,
  userId: string,
): Promise<NextResponse | null> {
  return limitAuthenticatedRequest(req, "portal-pay", userId, {
    perIp: 60,
    perUser: 30,
    windowMs: PAY_WINDOW_MS,
  });
}

export async function limitPortalPaymentsExport(
  req: Request,
  userId: string,
): Promise<NextResponse | null> {
  return limitAuthenticatedRequest(req, "portal-payments-export", userId, {
    perIp: 30,
    perUser: 15,
    windowMs: PAY_WINDOW_MS,
  });
}

export async function limitPortalPaySync(
  req: Request,
  userId: string,
): Promise<NextResponse | null> {
  return limitAuthenticatedRequest(req, "portal-pay-sync", userId, {
    perIp: 40,
    perUser: 20,
    windowMs: PAY_WINDOW_MS,
  });
}
