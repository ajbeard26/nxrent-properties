import bcrypt from "bcryptjs";
import { verifyGoogleIdToken, type GoogleIdTokenClaims } from "@/lib/google-oauth";
import { googleOAuthClientAudiences } from "@/lib/google-oauth-audiences";
import { prisma } from "@/lib/prisma";

type OwnerSensitiveAuthInput = {
  password?: string;
  googleIdToken?: string;
  requireRecentGoogle?: boolean;
};

export async function verifyGoogleIdTokenForApp(idToken: string): Promise<GoogleIdTokenClaims | null> {
  const audiences = googleOAuthClientAudiences();
  if (!audiences.length) return null;
  for (const aud of audiences) {
    try {
      return await verifyGoogleIdToken(idToken, aud);
    } catch {
      /* try next */
    }
  }
  return null;
}

export async function verifyOwnerSensitiveAuth(
  userId: string,
  input: OwnerSensitiveAuthInput,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (input.password != null && typeof input.password !== "string" || input.googleIdToken != null && typeof input.googleIdToken !== "string") return { ok: false, error: "Invalid authentication input." };
  const password = (input.password || "").trim();
  const googleIdToken = (input.googleIdToken || "").trim();

  if (!password && !googleIdToken) {
    return { ok: false, error: "Confirm with your password or Google account." };
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { password: true, googleSub: true, email: true },
  });
  if (!user) {
    return { ok: false, error: "Account not found." };
  }

  if (googleIdToken) {
    const claims = await verifyGoogleIdTokenForApp(googleIdToken);
    if (!claims) {
      return { ok: false, error: "Google sign-in could not be verified. Try again." };
    }
    if (input.requireRecentGoogle && (!claims.iat || Date.now() / 1000 - claims.iat > 300 || claims.iat > Date.now() / 1000 + 60)) return { ok: false, error: "Confirm with Google again. Closure requires a fresh verification from the last five minutes." };
    if (!user.googleSub) {
      return {
        ok: false,
        error: "This account does not use Google sign-in. Confirm with your password instead.",
      };
    }
    if (claims.sub !== user.googleSub) {
      return {
        ok: false,
        error: "Use the same Google account you signed in with for this workspace.",
      };
    }
    if (
      claims.email &&
      user.email &&
      claims.email.toLowerCase() !== user.email.toLowerCase()
    ) {
      return { ok: false, error: "Google email does not match your NXRENT account." };
    }
    return { ok: true };
  }

  if (!password) {
    if (user.googleSub && !user.password) {
      return { ok: false, error: "Confirm with Google to continue." };
    }
    return { ok: false, error: "Enter your password to confirm." };
  }

  if (!user.password) {
    return {
      ok: false,
      error: "This workspace uses Google sign-in. Use the Google button to confirm.",
    };
  }

  const valid = await bcrypt.compare(password, user.password);
  if (!valid) {
    return { ok: false, error: "Invalid password" };
  }

  return { ok: true };
}
