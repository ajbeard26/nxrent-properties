import { NextResponse } from "next/server";
import {
  gateSignTokenRequest,
  markAgreementViewed,
  signSessionDto,
} from "@/lib/agreements/sign-session";
import { loadAgreementSignSession } from "@/lib/agreements/tokens";

type Ctx = { params: Promise<{ token: string }> };

/** GET /api/agreements/sign/[token] — public signing session (marks VIEWED). */
export async function GET(req: Request, ctx: Ctx) {
  const { token } = await ctx.params;
  const gated = await gateSignTokenRequest(req, token);
  if ("error" in gated) return gated.error;

  await markAgreementViewed(gated.session, gated.ip, gated.userAgent);
  const refreshed = await loadAgreementSignSession(token);
  if (!refreshed) {
    return NextResponse.json({ error: "This signing link is invalid or has expired." }, { status: 404 });
  }

  return NextResponse.json({ session: signSessionDto(refreshed) });
}
