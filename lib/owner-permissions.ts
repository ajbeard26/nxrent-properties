import type { OwnerWorkspaceStanding } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { normalizePlan } from "@/lib/plans";
import { reconcileOwnerBillingStanding } from "@/lib/owner-billing-standing";
import { type OwnerPermissionKey } from "@/lib/owner-permission-options";
export {   normalizeOwnerPermissionKeys } from "@/lib/owner-permission-options";

import { STANDARD_ROLE_PERMISSIONS } from "@/lib/standard-role-permission-baselines";
import { isOrphanGoogleSignupSalon } from "@/lib/team-invite-google-auth";

type StandardOwnerRole = "VIEWER" | "BILLING" | "OPS" | "ADMIN";

export type OwnerAccessContext = {
  ownerId: string;
  plan: "SOLO" | "GROWTH" | "SCALE";
  actorUserId: string;
  role: { type: "PRIMARY_OWNER" } | { type: "STANDARD"; standardRole: StandardOwnerRole } | { type: "CUSTOM"; roleId: string };
  permissions: Set<OwnerPermissionKey>;
  locationScope: "ALL" | "ASSIGNED";
  locationIds: Set<string>;
  workspaceStanding: OwnerWorkspaceStanding;
  workspaceStandingNote: string | null;
};

export type OwnerSessionUser = {
  id: string;
  email?: string;
  role: string;
  salonOwner?: {
    id: string;
    selectedPlan?: unknown;
    workspaceStanding?: OwnerWorkspaceStanding;
    workspaceStandingNote?: string | null;
  } | null;
};

const PRIMARY_OWNER_PERMISSIONS = STANDARD_ROLE_PERMISSIONS.ADMIN;

const SALON_OWNER_CTX_SELECT = {
  id: true,
  userId: true,
  email: true,
  name: true,
  salonName: true,
  onboardingCompleted: true,
  googleSignupStartedAt: true,
  selectedPlan: true,
  createdAt: true,
  referralCreditBalanceMonths: true,
  ownerSubscriptionNextChargeAt: true,
  stripeSubscriptionStatus: true,
  workspaceStanding: true,
  workspaceStandingNote: true,
  workspaceStandingSetAt: true,
} as const;

type SalonOwnerCtxRow = {
  id: string;
  userId: string | null;
  email: string;
  name: string | null;
  salonName: string | null;
  onboardingCompleted: boolean;
  googleSignupStartedAt: Date | null;
  selectedPlan: unknown;
  createdAt: Date;
  referralCreditBalanceMonths: number;
  ownerSubscriptionNextChargeAt: Date | null;
  stripeSubscriptionStatus: string | null;
  workspaceStanding: OwnerWorkspaceStanding;
  workspaceStandingNote: string | null;
  workspaceStandingSetAt: Date | null;
};

async function resolveOwnerFromMembership(userId: string) {
  const membership = await prisma.ownerTeamMember.findFirst({
    where: { userId },
    include: {
      owner: true,
      customRole: {
        include: {
          permissions: true,
        },
      },
      locations: { select: { locationId: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  return membership;
}

/** Link an orphan SalonOwner row (same email, no userId) to the signed-in primary owner. */
async function repairOrphanSalonOwnerLink(user: OwnerSessionUser): Promise<SalonOwnerCtxRow | null> {
  const email = user.email?.trim().toLowerCase();
  if (!email || user.role !== "OWNER") return null;

  const orphan = await prisma.salonOwner.findFirst({
    where: { email: { equals: email, mode: "insensitive" }, userId: null },
    select: SALON_OWNER_CTX_SELECT,
  });
  if (!orphan) return null;

  await prisma.salonOwner.updateMany({
    where: { id: orphan.id, userId: null },
    data: { userId: user.id },
  });

  return { ...orphan, userId: user.id };
}

/**
 * Resolve the salon workspace row for a signed-in user.
 * Falls back to userId lookup and (OWNER only) same-email orphan repair when session relation is stale.
 */
async function resolveSalonOwnerRecordForUser(user: OwnerSessionUser): Promise<SalonOwnerCtxRow | null> {
  if (user.salonOwner?.id) {
    const bySession = await prisma.salonOwner.findUnique({
      where: { id: user.salonOwner.id },
      select: SALON_OWNER_CTX_SELECT,
    });
    if (bySession?.userId === user.id) return bySession;
    if (bySession && !bySession.userId && user.role === "OWNER") {
      await prisma.salonOwner.updateMany({
        where: { id: bySession.id, userId: null },
        data: { userId: user.id },
      });
      return { ...bySession, userId: user.id };
    }
  }

  const byUserId = await prisma.salonOwner.findUnique({
    where: { userId: user.id },
    select: SALON_OWNER_CTX_SELECT,
  });
  if (byUserId) return byUserId;

  return repairOrphanSalonOwnerLink(user);
}

async function buildPrimaryOwnerContext(
  user: OwnerSessionUser,
  owner: SalonOwnerCtxRow,
): Promise<OwnerAccessContext> {
  const plan = normalizePlan(String(owner.selectedPlan));
  const st = await reconcileOwnerBillingStanding({
    id: owner.id,
    email: owner.email,
    ownerName: owner.name,
    salonName: owner.salonName,
    createdAt: owner.createdAt,
    referralCreditBalanceMonths: owner.referralCreditBalanceMonths,
    ownerSubscriptionNextChargeAt: owner.ownerSubscriptionNextChargeAt,
    stripeSubscriptionStatus: owner.stripeSubscriptionStatus,
    workspaceStanding: owner.workspaceStanding ?? "ACTIVE",
    workspaceStandingNote: owner.workspaceStandingNote ?? null,
    workspaceStandingSetAt: owner.workspaceStandingSetAt,
  });
  return {
    ownerId: owner.id,
    plan,
    actorUserId: user.id,
    role: { type: "PRIMARY_OWNER" as const },
    permissions: new Set(PRIMARY_OWNER_PERMISSIONS),
    locationScope: "ALL",
    locationIds: new Set<string>(),
    ...st,
  } satisfies OwnerAccessContext;
}

async function buildTeamMemberContext(
  user: OwnerSessionUser,
  membership: NonNullable<Awaited<ReturnType<typeof resolveOwnerFromMembership>>>,
): Promise<OwnerAccessContext> {
  const plan = normalizePlan(String(membership.owner.selectedPlan));
  const roleType = membership.roleType === "CUSTOM" ? "CUSTOM" : "STANDARD";
  const locationScope = membership.locationScope === "ASSIGNED" ? "ASSIGNED" : "ALL";
  const locationIds = new Set(membership.locations.map((assignment) => assignment.locationId));

  const st = await reconcileOwnerBillingStanding({
    id: membership.owner.id,
    email: membership.owner.email,
    ownerName: membership.owner.name,
    salonName: membership.owner.salonName,
    createdAt: membership.owner.createdAt,
    referralCreditBalanceMonths: membership.owner.referralCreditBalanceMonths,
    ownerSubscriptionNextChargeAt: membership.owner.ownerSubscriptionNextChargeAt,
    stripeSubscriptionStatus: membership.owner.stripeSubscriptionStatus,
    workspaceStanding: membership.owner.workspaceStanding ?? "ACTIVE",
    workspaceStandingNote: membership.owner.workspaceStandingNote ?? null,
    workspaceStandingSetAt: membership.owner.workspaceStandingSetAt,
  });

  if (roleType === "CUSTOM" && plan !== "SCALE") {
    return {
      ownerId: membership.ownerId,
      plan,
      actorUserId: user.id,
      role: { type: "STANDARD", standardRole: "VIEWER" },
      permissions: new Set(STANDARD_ROLE_PERMISSIONS.VIEWER),
      locationScope,
      locationIds,
      ...st,
    } satisfies OwnerAccessContext;
  }

  if (roleType === "CUSTOM" && membership.customRole) {
    const perms = membership.customRole.permissions.map((p) => p.key).filter(Boolean) as OwnerPermissionKey[];
    return {
      ownerId: membership.ownerId,
      plan,
      actorUserId: user.id,
      role: { type: "CUSTOM", roleId: membership.customRole.id },
      permissions: new Set(perms),
      locationScope,
      locationIds,
      ...st,
    } satisfies OwnerAccessContext;
  }

  const rawStandard = String(membership.standardRole || "VIEWER").toUpperCase();
  const standardRole: StandardOwnerRole =
    rawStandard === "BILLING" || rawStandard === "OPS" || rawStandard === "ADMIN"
      ? (rawStandard as StandardOwnerRole)
      : "VIEWER";
  return {
    ownerId: membership.ownerId,
    plan,
    actorUserId: user.id,
    role: { type: "STANDARD", standardRole },
    permissions: new Set(STANDARD_ROLE_PERMISSIONS[standardRole] ?? STANDARD_ROLE_PERMISSIONS.VIEWER),
    locationScope,
    locationIds,
    ...st,
  } satisfies OwnerAccessContext;
}

export async function getOwnerAccessContext(user: OwnerSessionUser | null | undefined) {
  if (!user) return null;

  if (user.role === "OWNER" || user.role === "ADMIN") {
    const owner = await resolveSalonOwnerRecordForUser(user);
    if (owner?.userId === user.id) {
      const membership = await resolveOwnerFromMembership(user.id);
      const orphanOwnSalon =
        owner &&
        !owner.onboardingCompleted &&
        isOrphanGoogleSignupSalon({
          onboardingCompleted: owner.onboardingCompleted,
          salonName: owner.salonName,
          googleSignupStartedAt: owner.googleSignupStartedAt,
        });
      if (!(membership && orphanOwnSalon)) {
        return buildPrimaryOwnerContext(user, owner);
      }
    }
  }

  if (user.role !== "OWNER" && user.role !== "TENANT" && user.role !== "ADMIN") {
    return null;
  }

  const membership = await resolveOwnerFromMembership(user.id);
  if (!membership) return null;

  return buildTeamMemberContext(user, membership);
}

export function hasOwnerPermission(ctx: OwnerAccessContext, permission: OwnerPermissionKey) {
  return ctx.permissions.has(permission);
}

export function canAccessOwnerLocation(ctx: OwnerAccessContext, locationId: string | null | undefined) {
  if (!locationId) return false;
  return ctx.locationScope === "ALL" || ctx.locationIds.has(locationId);
}

export function ownerLocationWhere(ctx: OwnerAccessContext) {
  return {
    ownerId: ctx.ownerId,
    ...(ctx.locationScope === "ASSIGNED" ? { id: { in: [...ctx.locationIds] } } : {}),
  };
}

/** Tenant relation filter that preserves assigned-location boundaries for managers. */
export function ownerTenantWhere(ctx: OwnerAccessContext) {
  return {
    location: ownerLocationWhere(ctx),
  };
}

/** Suite relation filter that preserves assigned-location boundaries for managers. */
export function ownerSuiteWhere(ctx: OwnerAccessContext) {
  return {
    location: ownerLocationWhere(ctx),
  };
}

/** Invoice relation filter that keeps billing tools inside a manager's assigned locations. */
export function ownerInvoiceWhere(ctx: OwnerAccessContext) {
  return {
    tenant: ownerTenantWhere(ctx),
  };
}

/** Payment relation filter that keeps recovery and reconciliation inside assigned locations. */
export function ownerPaymentWhere(ctx: OwnerAccessContext) {
  return {
    tenant: ownerTenantWhere(ctx),
  };
}

/**
 * Resolve the owner access context for a session user and assert a required permission.
 * Returns { ctx } on success, or { error: NextResponse } with a 401/403 response.
 */
export async function requireOwnerCtx(
  user: OwnerSessionUser | null | undefined,
  permission: OwnerPermissionKey,
): Promise<{ ctx: OwnerAccessContext } | { error: import("next/server").NextResponse }> {
  const { NextResponse } = await import("next/server");
  if (!user) {
    return { error: NextResponse.json({ error: "Not logged in", code: "NOT_LOGGED_IN" }, { status: 401 }) };
  }
  if (user.role !== "OWNER" && user.role !== "TENANT" && user.role !== "ADMIN") {
    return {
      error: NextResponse.json(
        { error: "Owner account required", code: "OWNER_ACCOUNT_REQUIRED" },
        { status: 403 },
      ),
    };
  }
  const ctx = await getOwnerAccessContext(user);
  if (!ctx) {
    return {
      error: NextResponse.json(
        {
          error:
            "Owner workspace not found. Your login may not be linked to a salon workspace yet.",
          code: "OWNER_WORKSPACE_NOT_LINKED",
        },
        { status: 403 },
      ),
    };
  }
  if (!hasOwnerPermission(ctx, permission)) {
    return {
      error: NextResponse.json(
        { error: "Permission denied", code: "OWNER_PERMISSION_DENIED" },
        { status: 403 },
      ),
    };
  }
  if (ctx.workspaceStanding !== "ACTIVE" && (ctx.workspaceStandingNote?.startsWith("NXRENT subscription payment recovery:") || ctx.workspaceStandingNote?.startsWith("Voluntary workspace closure:")) && !permission.startsWith("settings.")) {
    return { error: NextResponse.json({ error: "Subscription payment is required. Billing and account recovery remain available.", code: "SUBSCRIPTION_PAYMENT_REQUIRED" }, { status: 403 }) };
  }
  return { ctx };
}
