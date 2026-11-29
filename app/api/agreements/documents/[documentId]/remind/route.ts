import { NextResponse } from "next/server";
import { requireAgreementsOwner } from "@/lib/agreements/access";
import { remindAgreementRecipients } from "@/lib/agreements/remind";

type Ctx = { params: Promise<{ documentId: string }> };

/** POST /api/agreements/documents/[documentId]/remind — resend signing invites. */
export async function POST(req: Request, ctx: Ctx) {
  const access = await requireAgreementsOwner(req, "tenants.write");
  if ("error" in access) return access.error;
  const { documentId } = await ctx.params;

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  const result = await remindAgreementRecipients({
    documentId,
    ownerId: access.owner.id,
    recipientId: body.recipientId != null && body.recipientId !== "" ? String(body.recipientId) : null,
    actorUserId: access.user?.id ?? null,
    actorLabel: access.owner.name || access.owner.salonName || "Owner",
    force: true,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, code: result.code },
      { status: result.status },
    );
  }

  const delivered = result.results.filter((r) => r.ok && r.delivered).length;
  const attempted = result.results.length;
  return NextResponse.json({
    success: true,
    delivered,
    attempted,
    results: result.results,
  });
}
