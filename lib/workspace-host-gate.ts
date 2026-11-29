import type { OwnerWorkspaceStanding } from "@/generated/prisma/client";
import { NextResponse } from "next/server";
import { getOwnerAccessContext } from "@/lib/owner-permissions";
import { resolveMappedSalonOwnerIdFromRequest } from "@/lib/workspace-domain";
import {
  assertTenantPortalLocked,
  resolveTenantWorkspaceOwnerId,
  type TenantSession,
} from "@/lib/tenant-portal-guard";

/** Enforce WorkspaceDomainMapping: custom host must match the signed-in workspace. */
export async function workspaceHostApiGate(
  req: Request,
  user: {
    id: string;
    role: string;
    salonOwner?: {
      id: string;
      userId: string | null;
      selectedPlan?: unknown;
      workspaceStanding?: OwnerWorkspaceStanding;
      workspaceStandingNote?: string | null;
    } | null;
    tenant?: {
      suite?: {
        location?: {
          owner?: { id?: string | null } | null;
        } | null;
      } | null;
    } | null;
  },
): Promise<NextResponse | null> {
  const mappedOwnerId = await resolveMappedSalonOwnerIdFromRequest(req);
  if (!mappedOwnerId) return null;

  if (user.role === "ADMIN") {
    return NextResponse.json(
      { error: "Use the main NXRENT domain for marketplace admin.", code: "HOST_ADMIN_BLOCKED" },
      { status: 403 },
    );
  }

  if (user.role === "OWNER") {
    const ctx = await getOwnerAccessContext(
      user as Parameters<typeof getOwnerAccessContext>[0],
    );
    if (!ctx || ctx.ownerId !== mappedOwnerId) {
      return NextResponse.json(
        { error: "This account does not belong to this salon domain.", code: "WORKSPACE_HOST_MISMATCH" },
        { status: 403 },
      );
    }
    return null;
  }

  if (user.role === "TENANT") {
    const oid = resolveTenantWorkspaceOwnerId(user as TenantSession);
    if (!oid || oid !== mappedOwnerId) {
      return NextResponse.json(
        { error: "This renter account is not for this salon site.", code: "WORKSPACE_HOST_MISMATCH" },
        { status: 403 },
      );
    }
    return null;
  }

  return null;
}

/** Custom domain + tenant portal: host must match tenant's salon, then standing rules. */
export async function assertTenantPortalApi(req: Request, user: TenantSession): Promise<NextResponse | null> {
  const tenantForHost = user.tenant;
  if (!tenantForHost) return assertTenantPortalLocked(user);

  const host = await workspaceHostApiGate(req, {
    id: "",
    role: "TENANT",
    salonOwner: null,
    tenant: tenantForHost,
  });
  if (host) return host;
  return assertTenantPortalLocked(user);
}
