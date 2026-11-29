import "server-only";
import { generateSecret, generateURI, verifySync } from "otplib";

export function createTotpEnrollment(email: string, issuer = "NXRENT") {
  const secret = generateSecret();
  const otpauthUrl = generateURI({ issuer, label: email, secret });
  return { secret, otpauthUrl };
}

export function verifyTotpCode(secret: string, code: string): boolean {
  const trimmed = String(code || "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(trimmed)) return false;
  try {
    const result = verifySync({
      secret,
      token: trimmed,
      epochTolerance: 30,
    });
    return Boolean(result?.valid);
  } catch {
    return false;
  }
}
