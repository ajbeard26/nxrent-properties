import { NextResponse } from "next/server";
import type { UserRole } from "@/generated/prisma/client";
import { limitAuthenticatedRequest } from "@/lib/authenticated-rate-limit";
import { getActualSessionUserLite, getSessionUserLite } from "@/lib/session";

export const ADMIN_JSON_HEADERS = {
  "Cache-Control": "no-store, private",
  Pragma: "no-cache",
} as const;

const WINDOW_MS = 15 * 60 * 1000;

export async function limitAdminSensitiveRead(
  req: Request,
  userId: string,
): Promise<NextResponse | null> {
  return limitAuthenticatedRequest(req, "admin-sensitive-read", userId, {
    perIp: 60,
    perUser: 45,
    windowMs: WINDOW_MS,
  });
}

export async function limitAdminMutation(
  req: Request,
  userId: string,
  bucket = "admin-mutation",
): Promise<NextResponse | null> {
  return limitAuthenticatedRequest(req, bucket, userId, {
    perIp: 40,
    perUser: 25,
    windowMs: WINDOW_MS,
  });
}

export async function limitAdminAuditActivity(
  req: Request,
  userId: string,
): Promise<NextResponse | null> {
  return limitAuthenticatedRequest(req, "support-audit-view", userId, {
    perIp: 240,
    perUser: 180,
    windowMs: WINDOW_MS,
  });
}

type AdminUser = NonNullable<Awaited<ReturnType<typeof getSessionUserLite>>>;

export async function requireAdminSession(
  opts: { message?: string } = {},
): Promise<AdminUser | NextResponse> {
  const user = await getSessionUserLite();
  if (!user) {
    return NextResponse.json(
      { error: opts.message ?? "Not logged in" },
      { status: 401, headers: ADMIN_JSON_HEADERS },
    );
  }
  if (user.role !== ("ADMIN" as UserRole)) {
    return NextResponse.json(
      { error: opts.message ?? "Marketplace staff account required" },
      { status: 403, headers: ADMIN_JSON_HEADERS },
    );
  }
  return user;
}

/** Marketplace staff identity before any active support audit session is applied. */
export async function requireActualAdminSession(
  opts: { message?: string } = {},
): Promise<AdminUser | NextResponse> {
  const user = await getActualSessionUserLite();
  if (!user) {
    return NextResponse.json(
      { error: opts.message ?? "Not logged in" },
      { status: 401, headers: ADMIN_JSON_HEADERS },
    );
  }
  if (user.role !== ("ADMIN" as UserRole)) {
    return NextResponse.json(
      { error: opts.message ?? "Marketplace staff account required" },
      { status: 403, headers: ADMIN_JSON_HEADERS },
    );
  }
  return user;
}

export function adminJson<T>(body: T, init?: { status?: number }): NextResponse {
  return NextResponse.json(body, {
    status: init?.status,
    headers: ADMIN_JSON_HEADERS,
  });
}

/** Strip verbose cron payloads before returning to the browser. */
export function sanitizeCronResultForAdmin(result: unknown): Record<string, unknown> {
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    return { summary: "completed" };
  }
  const r = result as Record<string, unknown>;
  const pick = ["ok", "processed", "sent", "checked", "settled", "invoicesPaid", "error", "message"];
  const out: Record<string, unknown> = {};
  for (const key of pick) {
    if (key in r) out[key] = r[key];
  }
  if (Object.keys(out).length === 0) {
    out.summary = "completed";
  }
  return out;
}
