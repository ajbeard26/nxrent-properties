import { prisma } from "@/lib/prisma";
import { canReactivateClosure } from "@/lib/owner-account-closure";
import { resumeOwnerSubscriptionAfterReactivate } from "@/lib/owner-closure-billing";
import { renterPortalUserIdsForOwner } from "@/lib/schedule-owner-workspace-closure";

type ReactivateOwnerWorkspaceResult =
  | { ok: true; ownerId: string; userIdsReactivated: string[] }
  | { ok: false; error: string; status: number };

export async function reactivateOwnerWorkspace(
  ownerId: string,
  opts?: { bypassReactivationWindow?: boolean },
): Promise<ReactivateOwnerWorkspaceResult> {
  if (await prisma.workspaceClosureRecord.findUnique({ where: { activeOwnerId: ownerId }, select: { id: true } })) return { ok: false, status: 409, error: "Choose a new plan in Settings → Billing. Access returns only after the new subscription payment is confirmed." };
  if (await prisma.workspaceClosureJob.findUnique({ where: { ownerId }, select: { id: true } })) return { ok: false, status: 410, error: "This workspace was permanently closed. Sign in to create a new workspace and subscription." };
  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: {
      id: true,
      userId: true,
      closureRequestedAt: true,
    },
  });

  if (!owner) {
    return { ok: false, error: "Salon owner workspace not found.", status: 404 };
  }

  if (!owner.closureRequestedAt) {
    return { ok: false, error: "This workspace is not scheduled for closure.", status: 400 };
  }

  if (!opts?.bypassReactivationWindow && !canReactivateClosure(owner.closureRequestedAt)) {
    return {
      ok: false,
      error:
        "The 7-day reactivation window has ended. Use admin re-enable or contact engineering for a manual restore.",
      status: 403,
    };
  }

  const teamRows = await prisma.ownerTeamMember.findMany({
    where: { ownerId: owner.id },
    select: { userId: true },
  });
  // Do not re-enable portals for moved-out / INACTIVE renters.
  const renterUserIds = await renterPortalUserIdsForOwner(owner.id, { excludeInactive: true });
  const userIds = [
    owner.userId,
    ...teamRows.map((t) => t.userId),
    ...renterUserIds,
  ].filter((id): id is string => Boolean(id));

  const billing = await resumeOwnerSubscriptionAfterReactivate(owner.id);
  if (!billing.ok) return { ok: false, status: 502, error: billing.error || "Subscription state could not be verified. Workspace access remains closed." };

  await prisma.$transaction(async (tx) => {
    await tx.salonOwner.update({
      where: { id: owner.id },
      data: { closureRequestedAt: null, closureReason: null },
    });
    if (userIds.length) {
      await tx.user.updateMany({
        where: { id: { in: userIds } },
        data: { isActive: true, sessionVersion: { increment: 1 } },
      });
    }
  });

  return { ok: true, ownerId: owner.id, userIdsReactivated: userIds };
}
