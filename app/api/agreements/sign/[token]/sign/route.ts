import { NextResponse } from "next/server";
import {
  applyAgreementSignature,
  gateSignTokenRequest,
  signSessionDto,
} from "@/lib/agreements/sign-session";
import { loadAgreementSignSession } from "@/lib/agreements/tokens";

type Ctx = { params: Promise<{ token: string }> };

/** POST /api/agreements/sign/[token]/sign — apply drawn/typed signature. */
export async function POST(req: Request, ctx: Ctx) {
  const { token } = await ctx.params;
  const gated = await gateSignTokenRequest(req, token);
  if ("error" in gated) return gated.error;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const result = await applyAgreementSignature(gated.session, body, gated.ip, gated.userAgent);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  // Token is revoked after sign — build response from prior session + status.
  const signedAt = new Date(result.signedAt);
  const signedName = String(body.signedName || gated.session.recipient.name);
  const signatureData =
    typeof body.signatureData === "string" && body.signatureData.startsWith("data:image/")
      ? body.signatureData
      : null;
  const dto = signSessionDto({
    ...gated.session,
    hasConsent: true,
    recipient: {
      ...gated.session.recipient,
      status: "SIGNED",
      signedAt,
      signedName,
      signatureMethod: String(body.signatureMethod || "draw"),
    },
    document: {
      ...gated.session.document,
      status: result.status,
      completedAt: result.status === "COMPLETED" ? new Date() : gated.session.document.completedAt,
    },
    coSigners: gated.session.coSigners.map((s) =>
      s.role === gated.session.recipient.role
        ? {
            ...s,
            status: "SIGNED",
            signedName,
            signatureData: signatureData ?? s.signatureData,
            signedAt,
          }
        : s,
    ),
  });

  // Prefer fresh load if token somehow still valid; otherwise return constructed dto.
  const refreshed = await loadAgreementSignSession(token);

  return NextResponse.json({
    success: true,
    status: result.status,
    signedAt: result.signedAt,
    session: refreshed ? signSessionDto(refreshed) : dto,
  });
}
