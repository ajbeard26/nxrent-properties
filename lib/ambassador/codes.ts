import crypto from "node:crypto";

/** Generate a short unique referral code (uppercase alphanumeric). */
export function generateAmbassadorReferralCode(seed?: string): string {
  const raw = crypto
    .createHash("sha256")
    .update(`${seed || ""}|${crypto.randomBytes(8).toString("hex")}|${Date.now()}`)
    .digest("base64url")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase();
  return `NX${raw.slice(0, 8)}`;
}

export function normalizeReferralCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 32);
}

export function ambassadorReferralUrl(code: string, origin?: string): string {
  const base = (origin || process.env.NEXT_PUBLIC_APP_URL || "https://nxrent.com").replace(/\/$/, "");
  return `${base}/register?amb=${encodeURIComponent(normalizeReferralCode(code))}`;
}
