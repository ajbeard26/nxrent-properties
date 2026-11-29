import { NextResponse } from "next/server";
import { limitAuthenticatedRequest } from "@/lib/authenticated-rate-limit";

const EXPORT_WINDOW_MS = 15 * 60 * 1000;

export async function limitOwnerReportingExport(
  req: Request,
  userId: string,
): Promise<NextResponse | null> {
  return limitAuthenticatedRequest(req, "owner-reporting-export", userId, {
    perIp: 40,
    perUser: 20,
    windowMs: EXPORT_WINDOW_MS,
  });
}
