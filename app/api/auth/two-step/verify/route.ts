import { NextResponse } from "next/server";
import { isRateLimited } from "@/lib/rate-limit";
import { clientIpFromRequest } from "@/lib/client-ip";
import { bannedIpGateResponse } from "@/lib/banned-ip";
import { verifyTwoStepPendingToken } from "@/lib/two-step-pending-token";
import { verifyTotpCode } from "@/lib/two-step-totp";
import { workspaceHostApiGate } from "@/lib/owner-workspace-gate";
import { completeLoginSessionResponse, loadUserForLoginSession } from "@/lib/auth-login-success";
import { resetLoginPasswordFailures } from "@/lib/login-password-failures";

export async function POST(req: Request) {
  try {
    const ip = clientIpFromRequest(req);
    const userAgent = req.headers.get("user-agent")?.slice(0, 512) ?? null;
    const banned = await bannedIpGateResponse(req);
    if (banned) return banned;
    if (await isRateLimited(`two-step-verify:${ip}`, 30, 15 * 60 * 1000)) {
      return NextResponse.json(
        { success: false, error: "Too many attempts. Please wait a few minutes and try again." },
        { status: 429 },
      );
    }

    let body: { twoStepToken?: string; code?: string; rememberDevice?: boolean };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return NextResponse.json({ success: false, error: "Invalid JSON" }, { status: 400 });
    }

    const pendingRaw = String(body.twoStepToken || "").trim();
    const code = String(body.code || "").trim();
    const rememberDevice = Boolean(body.rememberDevice);

    if (!pendingRaw || !code) {
      return NextResponse.json({ success: false, error: "Verification code is required." }, { status: 400 });
    }

    const pending = verifyTwoStepPendingToken(pendingRaw);
    if (!pending) {
      return NextResponse.json(
        { success: false, error: "This sign-in step expired. Go back and sign in again." },
        { status: 401 },
      );
    }

    const user = await loadUserForLoginSession(pending.userId);
    if (!user || !user.isActive) {
      return NextResponse.json({ success: false, error: "Invalid session" }, { status: 401 });
    }
    if (user.sessionVersion !== pending.sessionVersion) {
      return NextResponse.json(
        { success: false, error: "Your sign-in changed. Please start over from the login page." },
        { status: 401 },
      );
    }
    if (!user.twoStepEnabled || !user.twoStepTotpSecret) {
      return NextResponse.json({ success: false, error: "2-Step Verification is not active on this account." }, { status: 400 });
    }
    if (!verifyTotpCode(user.twoStepTotpSecret, code)) {
      return NextResponse.json(
        { success: false, error: "That code does not match. Check the time on your phone and try again." },
        { status: 401 },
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

    resetLoginPasswordFailures(user.email.trim().toLowerCase());

    return completeLoginSessionResponse(req, user, { ip, userAgent, rememberDevice });
  } catch (e) {
    console.error("two-step verify", e);
    return NextResponse.json({ success: false, error: "Verification failed" }, { status: 500 });
  }
}
