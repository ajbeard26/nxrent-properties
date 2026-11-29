import type { OwnerWorkspaceStanding } from "@/generated/prisma/client";
import { NextResponse } from "next/server";
import { tenantPortalHoldCopy } from "@/lib/owner-workspace-hold-copy";

export type TenantSession = {
  role: string;
  tenant?: {
    location?: {
      owner?: {
        id?: string;
        workspaceStanding?: OwnerWorkspaceStanding;
        workspaceStandingNote?: string | null;
      } | null;
    } | null;
    suite?: {
      location?: {
        owner?: {
          id?: string;
          workspaceStanding?: OwnerWorkspaceStanding;
          workspaceStandingNote?: string | null;
        } | null;
      } | null;
    } | null;
  } | null;
};

function resolveTenantWorkspaceOwner(user: TenantSession) {
  return user.tenant?.suite?.location?.owner ?? user.tenant?.location?.owner ?? null;
}

export function resolveTenantWorkspaceOwnerId(user: TenantSession): string | null {
  const owner = resolveTenantWorkspaceOwner(user);
  return owner?.id ?? null;
}

/** UI / lightweight checks: whether the renter portal should show a lock state. */
export function tenantPortalLockInfo(user: TenantSession):
  | { locked: false }
  | { locked: true; standing: OwnerWorkspaceStanding; message: string } {
  if (!user.tenant) return { locked: false };
  if (user.role !== "TENANT" && user.role !== "OWNER") return { locked: false };
  const owner = resolveTenantWorkspaceOwner(user);
  if (!owner) return { locked: false };
  const s = owner.workspaceStanding ?? "ACTIVE";
  if (s === "ACTIVE") return { locked: false };
  const canned = tenantPortalHoldCopy(s);
  const message = canned.body;
  return { locked: true, standing: s, message };
}

/** When the linked salon owner is not ACTIVE, block renter portal APIs. */
export function assertTenantPortalLocked(user: TenantSession): NextResponse | null {
  const info = tenantPortalLockInfo(user);
  if (!info.locked) return null;
  return NextResponse.json(
    { error: info.message, code: "PORTAL_OWNER_LOCKED", standing: info.standing },
    { status: 403 },
  );
}
