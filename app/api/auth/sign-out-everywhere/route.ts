import { NextResponse } from "next/server";
import { authSessionCookieOptions, clearCookieVariants } from "@/lib/auth-cookie";
import { DEVICE_TRUST_COOKIE } from "@/lib/device-trust";
import { comparePassword } from "@/lib/auth";
import { blockDemoMutation } from "@/lib/demo-guard";
import { prisma } from "@/lib/prisma";
import { clientIpFromRequest } from "@/lib/client-ip";
import { isRateLimited } from "@/lib/rate-limit";
import { InputValidationError, readJsonObject } from "@/lib/api-input";
import { requireRole } from "@/lib/require-role";
import { verifyGoogleIdTokenForApp } from "@/lib/verify-owner-sensitive-auth";
import { emailsMatchForGoogleAccount } from "@/lib/google-consumer-email";

/** Bump sessionVersion (invalidates all JWTs for this user) and clear the current cookie. */
export async function POST(req: Request) {
  const user = await requireRole(["ADMIN", "OWNER", "TENANT"], { message: "Not signed in" });
  if (user instanceof NextResponse) return user;

  const ip = clientIpFromRequest(req);
  if (await isRateLimited(`sign-out-everywhere:ip:${ip}`, 40, 15 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many attempts. Please wait and try again." }, { status: 429 });
  }
  if (await isRateLimited(`sign-out-everywhere:user:${user.id}`, 12, 15 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many attempts. Please wait and try again." }, { status: 429 });
  }

  const demoBlock = blockDemoMutation(user, "Demo sandboxes cannot use sign out everywhere.");
  if (demoBlock) return demoBlock;

  let currentPassword = "";
  let googleIdToken = "";
  try {
    const body = await readJsonObject(req);
    currentPassword = typeof body.currentPassword === "string" ? body.currentPassword.trim() : "";
    googleIdToken = typeof body.googleIdToken === "string" ? body.googleIdToken.trim() : "";
  } catch (error) {
    if (error instanceof InputValidationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const dbUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: { password: true, googleSub: true, email: true },
  });
  if (!dbUser) {
    return NextResponse.json({ error: "Account not found" }, { status: 404 });
  }

  let verified = false;

  if (googleIdToken) {
    if (!dbUser.googleSub) {
      return NextResponse.json(
        { error: "This account does not use Google sign-in. Confirm with your password instead." },
        { status: 400 },
      );
    }
    const claims = await verifyGoogleIdTokenForApp(googleIdToken);
    if (!claims || claims.sub !== dbUser.googleSub) {
      return NextResponse.json(
        { error: "Use the same Google account you sign in with for this portal." },
        { status: 400 },
      );
    }
    if (
      claims.email &&
      dbUser.email &&
      !emailsMatchForGoogleAccount(dbUser.email, claims.email)
    ) {
      return NextResponse.json({ error: "Google email does not match your NXRENT account." }, { status: 400 });
    }
    verified = true;
  } else if (currentPassword) {
    if (!dbUser.password) {
      return NextResponse.json(
        {
          error:
            "This portal uses Google sign-in. Confirm with Google to sign out everywhere, or set a password first.",
        },
        { status: 400 },
      );
    }
    const ok = await comparePassword(currentPassword, dbUser.password);
    if (!ok) {
      return NextResponse.json({ error: "Current password is incorrect" }, { status: 400 });
    }
    verified = true;
  } else {
    return NextResponse.json(
      {
        error: dbUser.googleSub && !dbUser.password
          ? "Confirm with Google to sign out everywhere."
          : "Enter your current password to sign out everywhere.",
      },
      { status: 400 },
    );
  }

  if (!verified) {
    return NextResponse.json({ error: "Confirmation failed." }, { status: 400 });
  }

  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: { sessionVersion: { increment: 1 } },
    }),
    prisma.userTrustedDevice.deleteMany({ where: { userId: user.id } }),
  ]);

  const res = NextResponse.json({ success: true });
  res.cookies.set("token", "", authSessionCookieOptions(req, { maxAge: 0 }));
  clearCookieVariants(res, req, DEVICE_TRUST_COOKIE);
  return res;
}
