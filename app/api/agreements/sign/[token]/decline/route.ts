import { NextResponse } from "next/server";
import {
  declineAgreementSignature,
  gateSignTokenRequest,
  signSessionDto,
} from "@/lib/agreements/sign-session";

type Ctx = { params: Promise<{ token: string }> };

/** POST /api/agreements/sign/[token]/decline */
export async function POST(req: Request, ctx: Ctx) {
  const { token } = await ctx.params;
  const gated = await gateSignTokenRequest(req, token);
  if ("error" in gated) return gated.error;

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  const reason = body.reason != null ? String(body.reason) : null;
  const result = await declineAgreementSignature(gated.session, reason, gated.ip, gated.userAgent);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  const dto = signSessionDto({
    ...gated.session,
    recipient: {
      ...gated.session.recipient,
      status: "DECLINED",
      declinedAt: new Date(),
    },
    document: {
      ...gated.session.document,
      status: result.status,
    },
  });

  return NextResponse.json({ success: true, status: result.status, session: dto });
}
