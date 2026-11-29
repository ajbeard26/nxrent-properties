import { NextResponse } from "next/server";

type TenantPortalActor = {
  role: string;
  salonOwner?: { id: string } | null;
  tenant?: { id: string; status?: string } | null;
};

/** Renter portal: linked tenant profile and role is renter or owner (dual workspace access). */
export function canAccessTenantPortal(user: TenantPortalActor | null | undefined): boolean {
  if (!user?.tenant?.id) return false;
  if (user.tenant.status === "INACTIVE") return false;
  return user.role === "TENANT" || user.role === "OWNER";
}

export function resolveLinkedWorkspaceRoles(
  user: TenantPortalActor | null | undefined,
): Array<"OWNER" | "TENANT"> {
  if (!user) return [];
  const roles: Array<"OWNER" | "TENANT"> = [];
  if (user.salonOwner?.id) roles.push("OWNER");
  if (canAccessTenantPortal(user)) roles.push("TENANT");
  return roles;
}

export function tenantPortalDeniedResponse() {
  return NextResponse.json({ error: "Renter account required" }, { status: 403 });
}

export function tenantPortalUnauthenticatedResponse() {
  return NextResponse.json({ error: "Not logged in" }, { status: 401 });
}

export function assertTenantPortalAccess(
  user: TenantPortalActor | null | undefined,
): NextResponse | null {
  if (!user) return tenantPortalUnauthenticatedResponse();
  if (!canAccessTenantPortal(user)) return tenantPortalDeniedResponse();
  return null;
}

function denyUnlessTenantPortal(
  user: TenantPortalActor | null | undefined,
): NextResponse | null {
  return assertTenantPortalAccess(user);
}

/** Portal API guard with a narrowed session user for TypeScript. */
export function requireTenantPortalSession<T extends TenantPortalActor>(
  user: T | null | undefined,
):
  | { ok: true; user: T & { tenant: NonNullable<T["tenant"]> } }
  | { ok: false; response: NextResponse } {
  const denied = denyUnlessTenantPortal(user);
  if (denied) return { ok: false, response: denied };
  return { ok: true, user: user as T & { tenant: NonNullable<T["tenant"]> } };
}
