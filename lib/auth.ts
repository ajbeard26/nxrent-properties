import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

function resolveAuthSecret(): string {
  const secret = process.env.AUTH_SECRET?.trim();
  if (secret) return secret;
  // Next "collect page data" imports route modules at build time; don't hard-fail the build.
  if (
    process.env.NEXT_PHASE === "phase-production-build" ||
    process.env.NEXT_PHASE === "phase-export"
  ) {
    return "build-time-placeholder-not-for-runtime-use";
  }
  throw new Error(
    "AUTH_SECRET environment variable is not set. Set a strong random value (e.g. openssl rand -hex 32).",
  );
}

// PASSWORDS
export async function hashPassword(password: string) {
  return bcrypt.hash(password, 10);
}

export async function comparePassword(password: string, hash: string | null | undefined) {
  if (hash == null || hash === "") return false;
  return bcrypt.compare(password, hash);
}

// TOKENS (sessionVersion in DB must match `sv` in the payload)
type JwtSessionPayload = { userId: string; sessionVersion: number };

export function createToken(userId: string, sessionVersion: number) {
  return jwt.sign({ userId, sv: sessionVersion }, resolveAuthSecret(), { expiresIn: "7d" });
}

export function verifyToken(token: string): JwtSessionPayload | null {
  try {
    const decoded = jwt.verify(token, resolveAuthSecret()) as { userId?: unknown; sv?: unknown };
    if (typeof decoded.userId !== "string" || !decoded.userId) return null;
    const sessionVersion =
      typeof decoded.sv === "number" && Number.isFinite(decoded.sv) ? Math.trunc(decoded.sv) : 0;
    return { userId: decoded.userId, sessionVersion };
  } catch {
    return null;
  }
}
