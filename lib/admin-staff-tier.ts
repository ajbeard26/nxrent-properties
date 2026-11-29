import type { AdminStaffTier } from "@/generated/prisma/client";
import { NextResponse } from "next/server";
import { ADMIN_JSON_HEADERS } from "@/lib/admin-api-security";
import type { getSessionUserLite } from "@/lib/session";

const TIER_RANK: Record<AdminStaffTier, number> = {
  SUPPORT: 1,
  BILLING: 2,
  SUPER_ADMIN: 3,
};

type SessionUser = NonNullable<Awaited<ReturnType<typeof getSessionUserLite>>>;

export function resolveAdminStaffTier(user: {
  role: string;
  adminStaffTier?: AdminStaffTier | null;
}): AdminStaffTier | null {
  if (user.role !== "ADMIN") return null;
  return user.adminStaffTier ?? "SUPER_ADMIN";
}

function adminStaffTierMeets(
  actual: AdminStaffTier | null | undefined,
  required: AdminStaffTier,
): boolean {
  const tier = actual ?? "SUPER_ADMIN";
  return TIER_RANK[tier] >= TIER_RANK[required];
}

export function requireAdminStaffTier(
  user: SessionUser,
  required: AdminStaffTier,
  opts: { message?: string } = {},
): NextResponse | null {
  if (user.role !== "ADMIN") {
    return NextResponse.json(
      { error: opts.message ?? "Marketplace staff account required" },
      { status: 403, headers: ADMIN_JSON_HEADERS },
    );
  }
  const tier = resolveAdminStaffTier(user);
  if (!tier || !adminStaffTierMeets(tier, required)) {
    return NextResponse.json(
      { error: opts.message ?? "Your marketplace staff role cannot perform this action." },
      { status: 403, headers: ADMIN_JSON_HEADERS },
    );
  }
  return null;
}
