import { NextResponse } from "next/server";
import {
  acceptAgreementConsent,
  gateSignTokenRequest,
  signSessionDto,
} from "@/lib/agreements/sign-session";
import { loadAgreementSignSession } from "@/lib/agreements/tokens";

type Ctx = { params: Promise<{ token: string }> };

/** POST /api/agreements/sign/[token]/consent — accept ESIGN disclosure. */
export async function POST(req: Request, ctx: Ctx) {
  const { token } = await ctx.params;
  const gated = await gateSignTokenRequest(req, token);
  if ("error" in gated) return gated.error;

  const result = await acceptAgreementConsent(gated.session, gated.ip, gated.userAgent);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  const refreshed = await loadAgreementSignSession(token);
  return NextResponse.json({
    success: true,
    session: refreshed ? signSessionDto(refreshed) : null,
  });
}
