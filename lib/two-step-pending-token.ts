import "server-only";
import jwt from "jsonwebtoken";

const SECRET = process.env.AUTH_SECRET;
const CLAIM = "nx_2sv_pnd";

function requireSecret(): string {
  if (!SECRET) {
    throw new Error("AUTH_SECRET is not set");
  }
  return SECRET;
}

export function createTwoStepPendingToken(userId: string, sessionVersion: number) {
  return jwt.sign({ userId, sv: sessionVersion, t: CLAIM }, requireSecret(), { expiresIn: "10m" });
}

export function verifyTwoStepPendingToken(token: string): { userId: string; sessionVersion: number } | null {
  try {
    const d = jwt.verify(token, requireSecret()) as { userId?: unknown; sv?: unknown; t?: unknown };
    if (d.t !== CLAIM || typeof d.userId !== "string" || !d.userId) return null;
    const sessionVersion =
      typeof d.sv === "number" && Number.isFinite(d.sv) ? Math.trunc(d.sv) : typeof d.sv === "string" && /^\d+$/.test(d.sv) ? parseInt(d.sv, 10) : 0;
    return { userId: d.userId, sessionVersion };
  } catch {
    return null;
  }
}
