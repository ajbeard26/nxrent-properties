import jwt from "jsonwebtoken";
import { cookies } from "next/headers";

export const SUPPORT_IMPERSONATION_COOKIE = "nxrent_support_audit";
const SUPPORT_IMPERSONATION_MAX_MINUTES = 60;

export type SupportImpersonationTargetType = "OWNER" | "RENTER";

export type SupportImpersonationClaims = {
  kind: "support_audit";
  sessionId: string;
  actorUserId: string;
  actorEmail: string;
  targetUserId: string;
  targetId: string;
  targetType: SupportImpersonationTargetType;
  targetName: string;
  reason: string;
  mode: "READ_ONLY";
  startedAt: string;
  expiresAt: string;
};

function resolveAuthSecret(): string {
  const secret = process.env.AUTH_SECRET?.trim();
  if (secret) return secret;
  if (
    process.env.NEXT_PHASE === "phase-production-build" ||
    process.env.NEXT_PHASE === "phase-export"
  ) {
    return "build-time-placeholder-not-for-runtime-use";
  }
  throw new Error("AUTH_SECRET environment variable is required for support audit mode.");
}

export function createSupportImpersonationToken(
  claims: SupportImpersonationClaims,
  durationMinutes: number,
): string {
  const minutes = Math.min(
    SUPPORT_IMPERSONATION_MAX_MINUTES,
    Math.max(5, Math.trunc(durationMinutes)),
  );
  return jwt.sign(
    {
      ...claims,
      iss: "nxrent",
      aud: "nxrent-support-audit",
      jti: claims.sessionId,
    },
    resolveAuthSecret(),
    { expiresIn: `${minutes}m` },
  );
}

export function verifySupportImpersonationToken(
  token: string | null | undefined,
): SupportImpersonationClaims | null {
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, resolveAuthSecret()) as Partial<SupportImpersonationClaims> & {
      alg?: unknown;
      aud?: unknown;
      iss?: unknown;
    };
    if (
      decoded.iss !== "nxrent" ||
      decoded.aud !== "nxrent-support-audit" ||
      decoded.kind !== "support_audit" ||
      decoded.mode !== "READ_ONLY" ||
      typeof decoded.sessionId !== "string" ||
      typeof decoded.actorUserId !== "string" ||
      typeof decoded.actorEmail !== "string" ||
      typeof decoded.targetUserId !== "string" ||
      typeof decoded.targetId !== "string" ||
      (decoded.targetType !== "OWNER" && decoded.targetType !== "RENTER") ||
      typeof decoded.targetName !== "string" ||
      typeof decoded.reason !== "string" ||
      typeof decoded.startedAt !== "string" ||
      typeof decoded.expiresAt !== "string"
    ) {
      return null;
    }
    return decoded as SupportImpersonationClaims;
  } catch {
    return null;
  }
}

export async function getSupportImpersonationClaims(): Promise<SupportImpersonationClaims | null> {
  const cookieStore = await cookies();
  return verifySupportImpersonationToken(
    cookieStore.get(SUPPORT_IMPERSONATION_COOKIE)?.value,
  );
}

export function supportImpersonationCookieOptions(durationMinutes: number) {
  return {
    httpOnly: true,
    sameSite: "strict" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.min(
      SUPPORT_IMPERSONATION_MAX_MINUTES,
      Math.max(5, Math.trunc(durationMinutes)),
    ) * 60,
  };
}
