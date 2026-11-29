import { NextResponse } from "next/server";
import { requireAgreementsOwner } from "@/lib/agreements/access";
import { duplicateAgreementDocument } from "@/lib/agreements/lifecycle";

type Ctx = { params: Promise<{ documentId: string }> };

/** POST /api/agreements/documents/[documentId]/duplicate — new draft from latest body. */
export async function POST(req: Request, ctx: Ctx) {
  const access = await requireAgreementsOwner(req, "tenants.write");
  if ("error" in access) return access.error;
  const { documentId } = await ctx.params;

  const result = await duplicateAgreementDocument({
    documentId,
    ownerId: access.owner.id,
    actorUserId: access.user?.id ?? null,
    actorLabel: access.owner.name || access.owner.salonName || "Owner",
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json({ success: true, documentId: result.documentId });
}
