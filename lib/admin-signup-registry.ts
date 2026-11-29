import { prisma } from "@/lib/prisma";
import { isDemoEmail } from "@/lib/demo-sandbox";
import {
  canReactivateClosure,
  isEligibleForPurge,
  scheduledPurgeAt,
} from "@/lib/owner-account-closure";
import {
  normalizeFoundingBlockEmail,
  recordFoundingOfferBlock,
} from "@/lib/founding-offer-block";
import { isInactiveCleanupClosure } from "@/lib/owner-workspace-closure-reason";
import { adminOwnerClosureStatusLabel } from "@/lib/admin-owner-closure-display";

export type SignupRegistryLifecycle =
  | "active"
  | "login_disabled"
  | "unverified"
  | "closure_scheduled"
  | "closure_locked"
  | "awaiting_purge"
  | "purged"
  | "founding_blocked";

type SignupRegistryRecordKind = "live" | "snapshot_only" | "blocked_email";

type SignupRegistryFoundingStatus = "blocked" | "applied" | "eligible" | "unknown";

export type SignupRegistryRow = {
  ownerId: string;
  recordKind: SignupRegistryRecordKind;
  salonName: string | null;
  ownerName: string | null;
  email: string;
  selectedPlan: string | null;
  signedUpAt: string | null;
  lifecycle: SignupRegistryLifecycle;
  lifecycleLabel: string;
  accountActive: boolean | null;
  emailVerified: boolean | null;
  onboardingCompleted: boolean | null;
  workspaceStanding: string | null;
  closureRequestedAt: string | null;
  closureReason: string | null;
  closureScheduledPurgeAt: string | null;
  lastSnapshotAt: string | null;
  snapshotCount: number;
  locations: number | null;
  suites: number | null;
  googleSignup: boolean;
  demoSandbox: boolean;
  foundingStatus: SignupRegistryFoundingStatus;
  foundingStatusLabel: string;
  foundingBlockReason: string | null;
  foundingBlockedAt: string | null;
  foundingDiscountApplied: boolean | null;
  foundingDiscountPercent: number | null;
};

export type SignupRegistrySummary = {
  total: number;
  live: number;
  snapshotOnly: number;
  blockedEmailOnly: number;
  active: number;
  loginDisabled: number;
  unverified: number;
  closureScheduled: number;
  closedInactive: number;
  purged: number;
  foundingBlocked: number;
  foundingApplied: number;
};

function signupFromSnapshotPayload(payload: string): string | null {
  try {
    const parsed = JSON.parse(payload) as { salonOwner?: { createdAt?: unknown } };
    const createdAt = parsed.salonOwner?.createdAt;
    if (typeof createdAt === "string" && createdAt.trim()) return createdAt;
    if (createdAt instanceof Date) return createdAt.toISOString();
  } catch {
    /* ignore malformed snapshot payload */
  }
  return null;
}

function foundingBlockReasonLabel(reason: string | null | undefined): string {
  switch ((reason || "").trim().toLowerCase()) {
    case "inactive_cleanup":
      return "Closed inactive";
    case "workspace_closed":
      return "Workspace closed";
    case "account_purged":
      return "Had account (purged)";
    default:
      return reason?.trim() || "Blocked";
  }
}

function resolveLifecycle(input: {
  snapshotOnly: boolean;
  blockedEmailOnly?: boolean;
  closureRequestedAt: Date | null;
  closureReason?: string | null;
  accountActive: boolean | null;
  emailVerified: boolean | null;
}): { lifecycle: SignupRegistryLifecycle; lifecycleLabel: string } {
  if (input.blockedEmailOnly) {
    return { lifecycle: "founding_blocked", lifecycleLabel: "Founding 50% blocked" };
  }
  if (input.snapshotOnly) {
    return { lifecycle: "purged", lifecycleLabel: "Purged (snapshot only)" };
  }
  if (input.closureRequestedAt) {
    const closureLabel =
      adminOwnerClosureStatusLabel({
        closureRequestedAt: input.closureRequestedAt.toISOString(),
        closureCanReactivate: canReactivateClosure(input.closureRequestedAt),
        closureReason: input.closureReason,
      }) || "Closed";
    if (canReactivateClosure(input.closureRequestedAt)) {
      return { lifecycle: "closure_scheduled", lifecycleLabel: closureLabel };
    }
    if (isEligibleForPurge(input.closureRequestedAt)) {
      return { lifecycle: "awaiting_purge", lifecycleLabel: "Awaiting purge" };
    }
    return { lifecycle: "closure_locked", lifecycleLabel: closureLabel };
  }
  if (input.emailVerified === false) {
    return { lifecycle: "unverified", lifecycleLabel: "Email not verified" };
  }
  if (input.accountActive === false) {
    return { lifecycle: "login_disabled", lifecycleLabel: "Login disabled" };
  }
  return { lifecycle: "active", lifecycleLabel: "Active" };
}

function resolveFoundingStatus(input: {
  blocked: boolean;
  blockReason: string | null;
  blockedAt: string | null;
  foundingDiscountApplied: boolean | null;
  foundingDiscountPercent: number | null;
}): Pick<
  SignupRegistryRow,
  | "foundingStatus"
  | "foundingStatusLabel"
  | "foundingBlockReason"
  | "foundingBlockedAt"
  | "foundingDiscountApplied"
  | "foundingDiscountPercent"
> {
  if (input.blocked) {
    return {
      foundingStatus: "blocked",
      foundingStatusLabel: `No founding 50% · ${foundingBlockReasonLabel(input.blockReason)}`,
      foundingBlockReason: input.blockReason,
      foundingBlockedAt: input.blockedAt,
      foundingDiscountApplied: input.foundingDiscountApplied,
      foundingDiscountPercent: input.foundingDiscountPercent,
    };
  }
  if (input.foundingDiscountApplied) {
    return {
      foundingStatus: "applied",
      foundingStatusLabel: `Founding ${input.foundingDiscountPercent ?? 50}% on`,
      foundingBlockReason: null,
      foundingBlockedAt: null,
      foundingDiscountApplied: true,
      foundingDiscountPercent: input.foundingDiscountPercent,
    };
  }
  if (input.foundingDiscountApplied === null) {
    return {
      foundingStatus: "unknown",
      foundingStatusLabel: "Founding unknown",
      foundingBlockReason: null,
      foundingBlockedAt: null,
      foundingDiscountApplied: null,
      foundingDiscountPercent: null,
    };
  }
  return {
    foundingStatus: "eligible",
    foundingStatusLabel: "Founding eligible",
    foundingBlockReason: null,
    foundingBlockedAt: null,
    foundingDiscountApplied: false,
    foundingDiscountPercent: input.foundingDiscountPercent ?? 0,
  };
}

export async function buildAdminSignupRegistry(): Promise<{
  generatedAt: string;
  summary: SignupRegistrySummary;
  rows: SignupRegistryRow[];
}> {
  const [owners, snapshotGroups, foundingBlocks] = await Promise.all([
    prisma.salonOwner.findMany({
      include: {
        user: {
          select: {
            isActive: true,
            ownerEmailVerifiedAt: true,
            googleSub: true,
          },
        },
        locations: {
          select: {
            suites: { select: { id: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.salonOwnerSnapshot.groupBy({
      by: ["ownerId"],
      _max: { createdAt: true },
      _count: { id: true },
    }),
    prisma.foundingOfferBlock.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        email: true,
        ownerId: true,
        salonName: true,
        reason: true,
        createdAt: true,
      },
    }),
  ]);

  // Keep blocklist in sync for closed live workspaces (survives later purge).
  const blockByEmail = new Map(
    foundingBlocks.map((b) => [normalizeFoundingBlockEmail(b.email), b] as const),
  );
  const missingClosed = owners.filter((owner) => {
    if (!owner.closureRequestedAt) return false;
    const email = normalizeFoundingBlockEmail(owner.email);
    return Boolean(email) && !blockByEmail.has(email);
  });
  if (missingClosed.length > 0) {
    await Promise.all(
      missingClosed.map((owner) =>
        recordFoundingOfferBlock({
          email: owner.email,
          ownerId: owner.id,
          salonName: owner.salonName || owner.name,
          reason:
            owner.closureReason === "INACTIVE_CLEANUP" ? "inactive_cleanup" : "workspace_closed",
        }),
      ),
    );
    const refreshed = await prisma.foundingOfferBlock.findMany({
      where: {
        email: {
          in: missingClosed.map((o) => normalizeFoundingBlockEmail(o.email)).filter(Boolean),
        },
      },
      select: {
        id: true,
        email: true,
        ownerId: true,
        salonName: true,
        reason: true,
        createdAt: true,
      },
    });
    for (const row of refreshed) {
      blockByEmail.set(normalizeFoundingBlockEmail(row.email), row);
    }
  }

  const snapshotMeta = new Map(
    snapshotGroups.map((g) => [
      g.ownerId,
      { lastAt: g._max.createdAt ?? null, count: g._count.id },
    ]),
  );

  const liveIds = new Set(owners.map((o) => o.id));
  const purgedIds = snapshotGroups.map((g) => g.ownerId).filter((id) => !liveIds.has(id));

  const purgedSnapshots =
    purgedIds.length > 0
      ? await prisma.salonOwnerSnapshot.findMany({
          where: { ownerId: { in: purgedIds } },
          orderBy: [{ ownerId: "asc" }, { createdAt: "desc" }],
          distinct: ["ownerId"],
          select: {
            ownerId: true,
            ownerEmail: true,
            salonName: true,
            createdAt: true,
            payload: true,
          },
        })
      : [];

  const rows: SignupRegistryRow[] = [];
  const emailsCovered = new Set<string>();

  for (const owner of owners) {
    const email = normalizeFoundingBlockEmail(owner.email) || owner.email;
    emailsCovered.add(email);
    const snap = snapshotMeta.get(owner.id);
    const suites = owner.locations.reduce((sum, loc) => sum + loc.suites.length, 0);
    const accountActive = owner.user?.isActive ?? null;
    const emailVerified = owner.user ? owner.user.ownerEmailVerifiedAt != null : null;
    const { lifecycle, lifecycleLabel } = resolveLifecycle({
      snapshotOnly: false,
      closureRequestedAt: owner.closureRequestedAt,
      closureReason: owner.closureReason,
      accountActive,
      emailVerified,
    });
    const block = blockByEmail.get(email) ?? null;
    const blocked = Boolean(block) || Boolean(owner.closureRequestedAt);
    const founding = resolveFoundingStatus({
      blocked,
      blockReason: block?.reason ?? (owner.closureRequestedAt ? "workspace_closed" : null),
      blockedAt: block?.createdAt.toISOString() ?? owner.closureRequestedAt?.toISOString() ?? null,
      foundingDiscountApplied: owner.foundingDiscountApplied,
      foundingDiscountPercent: owner.foundingDiscountPercent,
    });

    rows.push({
      ownerId: owner.id,
      recordKind: "live",
      salonName: owner.salonName,
      ownerName: owner.name,
      email: owner.email,
      selectedPlan: owner.selectedPlan,
      signedUpAt: owner.createdAt.toISOString(),
      lifecycle,
      lifecycleLabel,
      accountActive,
      emailVerified,
      onboardingCompleted: owner.onboardingCompleted,
      workspaceStanding: owner.workspaceStanding,
      closureRequestedAt: owner.closureRequestedAt?.toISOString() ?? null,
      closureReason: owner.closureReason ?? null,
      closureScheduledPurgeAt: owner.closureRequestedAt
        ? scheduledPurgeAt(owner.closureRequestedAt).toISOString()
        : null,
      lastSnapshotAt: snap?.lastAt?.toISOString() ?? null,
      snapshotCount: snap?.count ?? 0,
      locations: owner.locations.length,
      suites,
      googleSignup: Boolean(owner.googleSignupStartedAt || owner.user?.googleSub),
      demoSandbox: isDemoEmail(owner.email),
      ...founding,
    });
  }

  for (const snap of purgedSnapshots) {
    const email = normalizeFoundingBlockEmail(snap.ownerEmail) || snap.ownerEmail;
    emailsCovered.add(email);
    const meta = snapshotMeta.get(snap.ownerId);
    const signedUpAt = signupFromSnapshotPayload(snap.payload) ?? snap.createdAt.toISOString();
    const block = blockByEmail.get(email) ?? null;
    const founding = resolveFoundingStatus({
      // Purged workspaces are never founding-eligible again for that email.
      blocked: true,
      blockReason: block?.reason ?? "workspace_closed",
      blockedAt: block?.createdAt.toISOString() ?? snap.createdAt.toISOString(),
      foundingDiscountApplied: null,
      foundingDiscountPercent: null,
    });

    rows.push({
      ownerId: snap.ownerId,
      recordKind: "snapshot_only",
      salonName: snap.salonName,
      ownerName: null,
      email: snap.ownerEmail,
      selectedPlan: null,
      signedUpAt,
      lifecycle: "purged",
      lifecycleLabel: "Purged (snapshot only)",
      accountActive: null,
      emailVerified: null,
      onboardingCompleted: null,
      workspaceStanding: null,
      closureRequestedAt: null,
      closureReason: null,
      closureScheduledPurgeAt: null,
      lastSnapshotAt: meta?.lastAt?.toISOString() ?? snap.createdAt.toISOString(),
      snapshotCount: meta?.count ?? 1,
      locations: null,
      suites: null,
      googleSignup: false,
      demoSandbox: isDemoEmail(snap.ownerEmail),
      ...founding,
    });
  }

  // Emails on the founding blocklist with no live owner / snapshot row still matter.
  for (const block of blockByEmail.values()) {
    const email = normalizeFoundingBlockEmail(block.email);
    if (!email || emailsCovered.has(email)) continue;
    const founding = resolveFoundingStatus({
      blocked: true,
      blockReason: block.reason,
      blockedAt: block.createdAt.toISOString(),
      foundingDiscountApplied: null,
      foundingDiscountPercent: null,
    });
    rows.push({
      ownerId: block.ownerId || `block:${block.id}`,
      recordKind: "blocked_email",
      salonName: block.salonName,
      ownerName: null,
      email: block.email,
      selectedPlan: null,
      signedUpAt: block.createdAt.toISOString(),
      lifecycle: "founding_blocked",
      lifecycleLabel: "Founding 50% blocked",
      accountActive: null,
      emailVerified: null,
      onboardingCompleted: null,
      workspaceStanding: null,
      closureRequestedAt: null,
      closureReason: block.reason === "inactive_cleanup" ? "INACTIVE_CLEANUP" : null,
      closureScheduledPurgeAt: null,
      lastSnapshotAt: null,
      snapshotCount: 0,
      locations: null,
      suites: null,
      googleSignup: false,
      demoSandbox: isDemoEmail(block.email),
      ...founding,
    });
  }

  rows.sort((a, b) => {
    const left = a.signedUpAt ? new Date(a.signedUpAt).getTime() : 0;
    const right = b.signedUpAt ? new Date(b.signedUpAt).getTime() : 0;
    return right - left;
  });

  const summary: SignupRegistrySummary = {
    total: rows.length,
    live: rows.filter((r) => r.recordKind === "live").length,
    snapshotOnly: rows.filter((r) => r.recordKind === "snapshot_only").length,
    blockedEmailOnly: rows.filter((r) => r.recordKind === "blocked_email").length,
    active: rows.filter((r) => r.lifecycle === "active").length,
    loginDisabled: rows.filter((r) => r.lifecycle === "login_disabled").length,
    unverified: rows.filter((r) => r.lifecycle === "unverified").length,
    closureScheduled: rows.filter((r) =>
      ["closure_scheduled", "closure_locked", "awaiting_purge"].includes(r.lifecycle),
    ).length,
    closedInactive: rows.filter(
      (r) =>
        (Boolean(r.closureRequestedAt) && isInactiveCleanupClosure(r.closureReason)) ||
        r.foundingBlockReason === "inactive_cleanup",
    ).length,
    purged: rows.filter((r) => r.lifecycle === "purged").length,
    foundingBlocked: rows.filter((r) => r.foundingStatus === "blocked").length,
    foundingApplied: rows.filter((r) => r.foundingStatus === "applied").length,
  };

  return {
    generatedAt: new Date().toISOString(),
    summary,
    rows,
  };
}
