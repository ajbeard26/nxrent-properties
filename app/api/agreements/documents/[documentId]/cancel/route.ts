import { NextResponse } from "next/server";
import { requireAgreementsOwner } from "@/lib/agreements/access";
import { cancelAgreementDocument } from "@/lib/agreements/send";

type Ctx = { params: Promise<{ documentId: string }> };

/** POST /api/agreements/documents/[documentId]/cancel — void pending envelope. */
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

  const result = await cancelAgreementDocument({
    documentId,
    ownerId: access.owner.id,
    actorUserId: access.user?.id ?? null,
    actorLabel: access.owner.name || access.owner.salonName || "Owner",
    reason: body.reason != null ? String(body.reason) : null,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, code: result.code },
      { status: result.status },
    );
  }

  return NextResponse.json({ success: true, documentId: result.documentId, status: result.status });
}
