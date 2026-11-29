import { NextResponse } from "next/server";
import type { OwnerPermissionKey } from "@/lib/owner-permission-options";
import { gateOwnerOrTeamWorkspace } from "@/lib/owner-workspace-gate";
import {
  requireOwnerCtx,
  type OwnerAccessContext,
  type OwnerSessionUser,
} from "@/lib/owner-permissions";

/** Primary owners and team staff (including renter logins with team access). */
export function isOwnerWorkspaceSessionRole(role: string): boolean {
  return role === "OWNER" || role === "TENANT";
}

type WorkspaceGateUser = Parameters<typeof gateOwnerOrTeamWorkspace>[1];

function asWorkspaceGateUser(user: OwnerSessionUser): WorkspaceGateUser {
  return user as WorkspaceGateUser;
}

export async function gateAndRequireOwnerCtx(
  req: Request,
  user: OwnerSessionUser | null | undefined,
  permission: OwnerPermissionKey,
): Promise<{ ctx: OwnerAccessContext } | { error: NextResponse }> {
  if (!user) {
    return { error: NextResponse.json({ error: "Not logged in" }, { status: 401 }) };
  }
  const gate = await gateOwnerOrTeamWorkspace(req, asWorkspaceGateUser(user));
  if (gate) return { error: gate };
  return requireOwnerCtx(user, permission);
}

export function requirePrimaryOwnerCtx(ctx: OwnerAccessContext): NextResponse | null {
  if (ctx.role.type !== "PRIMARY_OWNER") {
    return NextResponse.json(
      {
        error: "Only the primary workspace owner can perform this action.",
        code: "PRIMARY_OWNER_REQUIRED",
      },
      { status: 403 },
    );
  }
  return null;
}
