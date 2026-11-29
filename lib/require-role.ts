import { NextResponse } from "next/server";
import type { UserRole } from "@/generated/prisma/client";
import { ADMIN_JSON_HEADERS } from "@/lib/admin-api-security";
import { getOwnerAccessContext } from "@/lib/owner-permissions";
import { getSessionUserLite } from "@/lib/session";

type SessionUser = NonNullable<Awaited<ReturnType<typeof getSessionUserLite>>>;

export async function requireRole(
  roles: UserRole | UserRole[],
  opts: { message?: string } = {},
): Promise<SessionUser | NextResponse> {
  const user = await getSessionUserLite();
  const allowed = Array.isArray(roles) ? roles : [roles];
  if (!user) {
    return NextResponse.json(
      { error: opts.message ?? "You do not have permission to access this resource." },
      { status: 401, headers: ADMIN_JSON_HEADERS },
    );
  }
  if (allowed.includes(user.role)) {
    return user;
  }
  // Renter portal login that is also on the owner team (same email, dual access).
  if (allowed.includes("OWNER") && user.role === "TENANT") {
    const ctx = await getOwnerAccessContext({
      id: user.id,
      role: user.role,
      salonOwner: user.salonOwner ?? null,
    });
    if (ctx) return user;
  }
  return NextResponse.json(
    { error: opts.message ?? "You do not have permission to access this resource." },
    { status: 403, headers: ADMIN_JSON_HEADERS },
  );
}

