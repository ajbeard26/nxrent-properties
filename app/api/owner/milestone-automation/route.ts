import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUserLite } from "@/lib/session";
import { gateOwnerOrTeamWorkspace } from "@/lib/owner-workspace-gate";
import { getOwnerAccessContext, hasOwnerPermission } from "@/lib/owner-permissions";
import { canUseRenewals } from "@/lib/plans";
import {
  normalizeMilestoneAutomationPatchField,
  resolveMilestoneAutomationMessages,
} from "@/lib/milestone-automation-messages";

/**
 * Partial update for Growth+ renter-facing milestone copy (salon owner → renters: birthday + work anniversary).
 * NXRENT → workspace owner join anniversary is Admin → Tools → Email.
 */
export async function PATCH(req: Request) {
  const user = await getSessionUserLite();
  if (!user) {
    return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  }
  const ws = await gateOwnerOrTeamWorkspace(req, user);
  if (ws) return ws;
  const ctx = await getOwnerAccessContext(user);
  if (!ctx || !hasOwnerPermission(ctx, "settings.write")) {
    return NextResponse.json({ error: "Permission denied" }, { status: 403 });
  }
  if (!canUseRenewals(ctx.plan)) {
    return NextResponse.json(
      { error: "Milestone automation messages require Growth or Scale." },
      { status: 403 },
    );
  }

  const body = await req.json();
  const ma =
    body && typeof body === "object" && body.milestoneAutomation && typeof body.milestoneAutomation === "object"
      ? (body.milestoneAutomation as Record<string, unknown>)
      : (body as Record<string, unknown>);

  const milestoneBirthdayMessage = normalizeMilestoneAutomationPatchField(ma.birthday);
  const milestoneRenterAnniversaryMessage = normalizeMilestoneAutomationPatchField(ma.renterAnniversary);

  if (milestoneBirthdayMessage === undefined && milestoneRenterAnniversaryMessage === undefined) {
    return NextResponse.json(
      { error: "Provide milestoneAutomation with birthday and/or renterAnniversary." },
      { status: 400 },
    );
  }

  const updated = await prisma.salonOwner.update({
    where: { id: ctx.ownerId },
    data: {
      ...(milestoneBirthdayMessage !== undefined ? { milestoneBirthdayMessage } : {}),
      ...(milestoneRenterAnniversaryMessage !== undefined ? { milestoneRenterAnniversaryMessage } : {}),
    },
    select: {
      milestoneBirthdayMessage: true,
      milestoneRenterAnniversaryMessage: true,
    },
  });

  return NextResponse.json({
    milestoneAutomation: resolveMilestoneAutomationMessages({
      milestoneBirthdayMessage: updated.milestoneBirthdayMessage,
      milestoneRenterAnniversaryMessage: updated.milestoneRenterAnniversaryMessage,
    }),
  });
}
