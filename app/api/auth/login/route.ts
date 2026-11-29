import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { clientIpFromRequest } from "@/lib/client-ip";
import { bannedIpGateResponse } from "@/lib/banned-ip";
import { isRateLimited } from "@/lib/rate-limit";
import {
  canReactivateClosure,
  reactivationDeadline,
  scheduledPurgeAt,
} from "@/lib/owner-account-closure";
import { OWNER_UNVERIFIED_PURGE_MS, ownerPrimaryNeedsEmailVerification } from "@/lib/owner-email-verification";
import { isOwnerSignupVerificationEnabled } from "@/lib/platform-policy";
import { purgeSalonOwnerAndUsers } from "@/lib/owner-purge";
import { workspaceHostApiGate } from "@/lib/owner-workspace-gate";
import { isDeviceTrustValid } from "@/lib/device-trust";
import { createTwoStepPendingToken } from "@/lib/two-step-pending-token";
import { completeLoginSessionResponse, resolveLoginRedirectTo } from "@/lib/auth-login-success";
import {
  recordLoginPasswordFailure,
  resetLoginPasswordFailures,
} from "@/lib/login-password-failures";
import { notifyRepeatedFailedPasswordAttempts } from "@/lib/login-security-alerts";
import { ingestAuthSecuritySignal } from "@/lib/behavior-security";
import { requestWantsNativeSessionToken } from "@/lib/mobile-native-auth";

/** Bcrypt hash for a fixed string — used so verify work is similar when the email is unknown. */
const BCRYPT_VERIFY_PLACEHOLDER =
  "$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";

export async function POST(req: Request) {
  try {
    const ip = clientIpFromRequest(req);
    const userAgent = req.headers.get("user-agent")?.slice(0, 512) ?? null;
    const banned = await bannedIpGateResponse(req);
    if (banned) return banned;
    if (await isRateLimited(`login:${ip}`, 10, 15 * 60 * 1000)) {
      return NextResponse.json(
        { success: false, error: "Too many sign-in attempts. Please wait a few minutes and try again." },
        { status: 429 }
      );
    }

    const body = await req.json();
    const { email, password } = body;
    const normalizedEmail = String(email || "").trim().toLowerCase();

    if (
      normalizedEmail &&
      await isRateLimited(`login:email:${normalizedEmail}`, 15, 15 * 60 * 1000)
    ) {
      return NextResponse.json(
        { success: false, error: "Too many sign-in attempts for this email. Please wait and try again." },
        { status: 429 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: {
        tenant: {
          include: {
            location: { select: { ownerId: true } },
            suite: {
              include: {
                location: {
                  include: {
                    owner: { select: { id: true } },
                  },
                },
              },
            },
          },
        },
        salonOwner: true,
      },
    });

    const hashForCompare = user?.password ?? BCRYPT_VERIFY_PLACEHOLDER;
    const passwordMatches = await bcrypt.compare(String(password ?? ""), hashForCompare);

    if (!user) {
      return NextResponse.json(
        { success: false, error: "Invalid credentials" },
        { status: 401 }
      );
    }

    if (!passwordMatches) {
      if (user.googleSub) {
        return NextResponse.json(
          {
            success: false,
            error: "This account uses Google. Continue with Google to sign in — no password needed.",
            code: "USE_GOOGLE",
          },
          { status: 401 },
        );
      }
      const fails = recordLoginPasswordFailure(normalizedEmail);
      const ownerId = user.salonOwner?.id ?? user.tenant?.location?.ownerId ?? null;
      void ingestAuthSecuritySignal({
        kind: "login_failed",
        userId: user.id,
        ownerId,
        email: user.email,
        ip,
        userAgent,
        summary: `Failed password sign-in (#${fails})`,
        meta: { failCount: fails },
      }).catch(() => {});
      if (fails === 3 || fails === 5 || fails === 10) {
        void notifyRepeatedFailedPasswordAttempts(user.id, fails, ownerId).catch(() => {});
      }
      return NextResponse.json(
        { success: false, error: "Invalid credentials" },
        { status: 401 }
      );
    }

    if (requestWantsNativeSessionToken(req) && user.role === "ADMIN") {
      return NextResponse.json(
        { success: false, error: "This account uses the web admin console." },
        { status: 403 },
      );
    }

    if (
      user.role === "OWNER" &&
      user.salonOwner &&
      (await isOwnerSignupVerificationEnabled()) &&
      !user.ownerEmailVerifiedAt
    ) {
      if (user.createdAt.getTime() + OWNER_UNVERIFIED_PURGE_MS < Date.now()) {
        try {
          await purgeSalonOwnerAndUsers(user.salonOwner.id);
        } catch (e) {
          console.error("purge unverified owner on login", e);
        }
        return NextResponse.json({ success: false, error: "Invalid credentials" }, { status: 401 });
      }
    }

    if (!user.isActive) {
      const so = user.salonOwner;
      if (so?.closureRequestedAt) {
        const closureAt = so.closureRequestedAt;
        if (canReactivateClosure(closureAt)) {
          return NextResponse.json(
            {
              success: false,
              code: "OWNER_PENDING_CLOSURE",
              error: `You closed this salon workspace. You can reactivate until ${reactivationDeadline(closureAt).toLocaleDateString()}. After that, data is permanently removed on ${scheduledPurgeAt(closureAt).toLocaleDateString()}.`,
              reactivateBefore: reactivationDeadline(closureAt).toISOString(),
              scheduledPurgeAt: scheduledPurgeAt(closureAt).toISOString(),
            },
            { status: 403 },
          );
        }
        return NextResponse.json(
          {
            success: false,
            code: "OWNER_CLOSED",
            error: `This salon workspace is closed. Scheduled data removal: ${scheduledPurgeAt(closureAt).toLocaleDateString()}. Contact NXrent support if you need help.`,
            scheduledPurgeAt: scheduledPurgeAt(closureAt).toISOString(),
          },
          { status: 403 },
        );
      }
      return NextResponse.json(
        {
          success: false,
          error: user.fraudMarkedAt
            ? "This account was flagged and disabled. Contact NXRENT support if you need help."
            : "This account has been disabled. Contact NXRENT support.",
          code: user.fraudMarkedAt ? "ACCOUNT_FLAGGED" : "ACCOUNT_DISABLED",
        },
        { status: 403 }
      );
    }

    const hostBlock = await workspaceHostApiGate(req, {
      id: user.id,
      role: user.role,
      salonOwner: user.salonOwner,
      tenant: user.tenant,
    });
    if (hostBlock) {
      const payload = (await hostBlock.json()) as { error?: string };
      return NextResponse.json(
        { success: false, error: payload.error ?? "Sign-in is not allowed on this domain." },
        { status: hostBlock.status },
      );
    }

    resetLoginPasswordFailures(normalizedEmail);

    const needsSecond =
      user.twoStepEnabled && Boolean(user.twoStepTotpSecret) && !(await isDeviceTrustValid(req, user.id));
    if (needsSecond) {
      const twoStepToken = createTwoStepPendingToken(user.id, user.sessionVersion);
      const redirectTo = await resolveLoginRedirectTo(user);
      const needsEmailVerification = await ownerPrimaryNeedsEmailVerification({
        id: user.id,
        role: user.role,
        ownerEmailVerifiedAt: user.ownerEmailVerifiedAt,
        salonOwner: user.salonOwner ? { userId: user.salonOwner.userId } : null,
      });
      return NextResponse.json({
        success: true,
        needsTwoStep: true,
        twoStepToken,
        role: user.role,
        redirectTo,
        needsEmailVerification,
        tenantName: user.tenant?.name ?? null,
        ownerName: user.salonOwner?.name ?? null,
      });
    }

    return completeLoginSessionResponse(req, user, { ip, userAgent, rememberDevice: false });
  } catch (error) {
    console.error("LOGIN ERROR:", error);
    return NextResponse.json(
      { success: false, error: "Login failed" },
      { status: 500 }
    );
  }
}
