import { NextResponse } from "next/server";
import { getSessionUserLite } from "@/lib/session";
import { gateOwnerOrTeamWorkspace } from "@/lib/owner-workspace-gate";
import { getOwnerAccessContext, hasOwnerPermission } from "@/lib/owner-permissions";
import { getSmsUsageBreakdown } from "@/lib/sms-usage-breakdown";
import { isOwnerWorkspaceSessionRole } from "@/lib/owner-workspace-api";

export async function GET(req: Request) {
  const user = await getSessionUserLite();
  if (!user) return NextResponse.json({ error: "Not logged in" }, { status: 401 });

  const gate = await gateOwnerOrTeamWorkspace(req, user);
  if (gate) return gate;

  if (!isOwnerWorkspaceSessionRole(user.role)) {
    return NextResponse.json({ error: "Owner account required" }, { status: 403 });
  }

  const ctx = await getOwnerAccessContext(user);
  if (!ctx || (!hasOwnerPermission(ctx, "settings.read") && !hasOwnerPermission(ctx, "messages.read"))) {
    return NextResponse.json({ error: "Permission denied" }, { status: 403 });
  }

  const breakdown = await getSmsUsageBreakdown(ctx.ownerId);
  if (!breakdown) {
    return NextResponse.json({ error: "Unable to resolve SMS usage" }, { status: 404 });
  }

  return NextResponse.json({
    success: true,
    ...breakdown,
    note:
      "Outbound SMS stops when the allotment is used. In-app messages, repairs, and inbound recording stay available.",
  });
}
