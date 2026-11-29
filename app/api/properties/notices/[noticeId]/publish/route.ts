import { limitAuthenticatedRequest } from "@/lib/authenticated-rate-limit";
import { prisma } from "@/lib/prisma";
import { recordOwnerWorkspaceAudit } from "@/lib/owner-workspace-audit";
import { publishPropertyNotice } from "@/lib/properties-notices";
import { gatePropertiesOwnerApi, noStoreJson } from "@/lib/properties-owner-gate";

type Ctx = { params: Promise<{ noticeId: string }> };

export async function POST(req: Request, ctxParams: Ctx) {
  const gated = await gatePropertiesOwnerApi(req, "properties.write");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;
  const { noticeId } = await ctxParams.params;

  const limited = await limitAuthenticatedRequest(req, "properties-notice-publish", ctx.actorUserId, {
    perIp: 20,
    perUser: 15,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const result = await publishPropertyNotice({
    ownerId: ctx.ownerId,
    noticeId,
    actorUserId: ctx.actorUserId,
  });
  if ("error" in result) {
    return noStoreJson({ error: result.error }, { status: result.status });
  }

  void recordOwnerWorkspaceAudit(prisma, {
    ownerId: ctx.ownerId,
    actorUserId: ctx.actorUserId,
    action: "properties.notice.published",
    targetType: "propertyNotice",
    targetId: noticeId,
    meta: { queued: result.queued },
  });

  return noStoreJson({ ok: true, queued: result.queued });
}
