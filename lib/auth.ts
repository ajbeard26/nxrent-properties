import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

const SECRET = process.env.AUTH_SECRET;

if (!SECRET) {
  throw new Error(
    "AUTH_SECRET environment variable is not set. Set a strong random value (e.g. openssl rand -hex 32)."
  );
}

// After the guard above, SECRET is guaranteed to be a non-empty string.
const VERIFIED_SECRET: string = SECRET;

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
  return jwt.sign({ userId, sv: sessionVersion }, VERIFIED_SECRET, { expiresIn: "7d" });
}

export function verifyToken(token: string): JwtSessionPayload | null {
  try {
    const decoded = jwt.verify(token, VERIFIED_SECRET) as { userId?: unknown; sv?: unknown };
    if (typeof decoded.userId !== "string" || !decoded.userId) return null;
    const sessionVersion =
      typeof decoded.sv === "number" && Number.isFinite(decoded.sv) ? Math.trunc(decoded.sv) : 0;
    return { userId: decoded.userId, sessionVersion };
  } catch {
    return null;
  }
}
