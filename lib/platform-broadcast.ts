import { TenantStatus } from "@/generated/prisma/client";
import {
  isDirectoryBillingOutreachStanding,
  type DirectoryStandingOwner,
} from "@/lib/admin-directory-standing";
import { DEMO_EMAIL_DOMAIN } from "@/lib/demo-sandbox";
import {
  DEFAULT_INACTIVE_OWNER_DAYS,
  inactiveOwnerCutoffDate,
} from "@/lib/inactive-owner-outreach-shared";
import { prisma } from "@/lib/prisma";

export type {  PlatformBroadcastTemplateId } from "@/lib/platform-broadcast-templates";
export {
  DEFAULT_PLATFORM_BROADCAST_TEMPLATE_ID,
  getPlatformBroadcastTemplate,
  listPlatformBroadcastTemplateSummaries,

} from "@/lib/platform-broadcast-templates";

type PlatformBroadcastAudience =
  | "owners"
  | "renters"
  | "suspended"
  | "inactive"
  | "closed";

export type PlatformBroadcastRecipient = {
  email: string;
  firstName: string;
  audience: PlatformBroadcastAudience;
  userId: string;
  ownerId?: string;
  tenantId?: string;
};

export type PlatformBroadcastAudienceOpts = {
  includeOwners: boolean;
  includeRenters: boolean;
  includeSuspendedOwners: boolean;
  includeInactiveOwners: boolean;
  includeClosedOwners: boolean;
  /** Days for inactive owner window (default 30). */
  inactiveDays?: number;
};

function normalizeEmail(email: string | null | undefined): string | null {
  const v = String(email ?? "").trim().toLowerCase();
  if (!v || !v.includes("@")) return null;
  if (v.endsWith(DEMO_EMAIL_DOMAIN)) return null;
  return v;
}

function firstNameFrom(name: string | null | undefined): string {
  const first = String(name ?? "").trim().split(/\s+/)[0];
  return first || "there";
}

const ownerBillingSelect = {
  id: true,
  email: true,
  name: true,
  salonName: true,
  userId: true,
  createdAt: true,
  workspaceStanding: true,
  workspaceStandingNote: true,
  workspaceStandingSetAt: true,
  ownerSubscriptionNextChargeAt: true,
  stripeSubscriptionStatus: true,
  stripeSubscriptionId: true,
  stripeCurrentPeriodEnd: true,
  referralCreditBalanceMonths: true,
  referralCreditBalanceDays: true,
  closureRequestedAt: true,
  user: { select: { email: true, name: true, isActive: true, lastSeenAt: true } },
} as const;

function toStandingOwner(row: {
  createdAt: Date;
  workspaceStanding: DirectoryStandingOwner["workspaceStanding"];
  workspaceStandingNote: string | null;
  workspaceStandingSetAt: Date | null;
  ownerSubscriptionNextChargeAt: Date | null;
  stripeSubscriptionStatus: string | null;
  stripeSubscriptionId: string | null;
  stripeCurrentPeriodEnd: Date | null;
  referralCreditBalanceMonths: number;
  referralCreditBalanceDays: number;
  closureRequestedAt: Date | null;
}): DirectoryStandingOwner {
  return {
    workspaceStanding: row.workspaceStanding,
    workspaceStandingNote: row.workspaceStandingNote,
    workspaceStandingSetAt: row.workspaceStandingSetAt,
    createdAt: row.createdAt,
    ownerSubscriptionNextChargeAt: row.ownerSubscriptionNextChargeAt,
    stripeSubscriptionStatus: row.stripeSubscriptionStatus,
    stripeSubscriptionId: row.stripeSubscriptionId,
    stripeCurrentPeriodEnd: row.stripeCurrentPeriodEnd,
    referralCreditBalanceMonths: row.referralCreditBalanceMonths,
    referralCreditBalanceDays: row.referralCreditBalanceDays,
    closureRequestedAt: row.closureRequestedAt,
  };
}

function upsertOwnerRecipient(
  byEmail: Map<string, PlatformBroadcastRecipient>,
  owner: {
    id: string;
    email: string;
    name: string | null;
    salonName: string | null;
    userId: string | null;
    user: { email: string | null; name: string | null } | null;
  },
  audience: PlatformBroadcastAudience,
) {
  const email = normalizeEmail(owner.email || owner.user?.email);
  if (!email || !owner.userId) return;
  const displayName =
    owner.name?.trim() || owner.user?.name?.trim() || owner.salonName?.trim() || "there";
  byEmail.set(email, {
    email,
    firstName: firstNameFrom(displayName),
    audience,
    userId: owner.userId,
    ownerId: owner.id,
  });
}

export async function listPlatformBroadcastRecipients(
  opts: PlatformBroadcastAudienceOpts,
): Promise<PlatformBroadcastRecipient[]> {
  const byEmail = new Map<string, PlatformBroadcastRecipient>();
  const inactiveDays = opts.inactiveDays ?? DEFAULT_INACTIVE_OWNER_DAYS;

  const needOwnerPool =
    opts.includeOwners ||
    opts.includeSuspendedOwners ||
    opts.includeInactiveOwners ||
    opts.includeClosedOwners;

  if (needOwnerPool) {
    const owners = await prisma.salonOwner.findMany({
      where: {
        userId: { not: null },
        ...(opts.includeClosedOwners &&
        !opts.includeOwners &&
        !opts.includeSuspendedOwners &&
        !opts.includeInactiveOwners
          ? { closureRequestedAt: { not: null } }
          : {}),
      },
      select: ownerBillingSelect,
      orderBy: { salonName: "asc" },
    });

    const cutoff = inactiveOwnerCutoffDate(inactiveDays).getTime();

    for (const owner of owners) {
      const isClosed = Boolean(owner.closureRequestedAt);
      const portalOn = Boolean(owner.user?.isActive);
      const standing = toStandingOwner(owner);
      const billingIssue = !isClosed && isDirectoryBillingOutreachStanding(standing);
      const lastSeen = owner.user?.lastSeenAt?.getTime() ?? null;
      const inactive =
        !isClosed &&
        portalOn &&
        (lastSeen === null || !Number.isFinite(lastSeen) || lastSeen < cutoff);

      if (opts.includeOwners && !isClosed && portalOn) {
        upsertOwnerRecipient(byEmail, owner, "owners");
      }
      if (opts.includeSuspendedOwners && billingIssue) {
        upsertOwnerRecipient(byEmail, owner, "suspended");
      }
      if (opts.includeInactiveOwners && inactive) {
        upsertOwnerRecipient(byEmail, owner, "inactive");
      }
      if (opts.includeClosedOwners && isClosed) {
        upsertOwnerRecipient(byEmail, owner, "closed");
      }
    }
  }

  if (opts.includeRenters) {
    const tenants = await prisma.tenant.findMany({
      where: {
        status: TenantStatus.ACTIVE,
        userId: { not: null },
        user: { isActive: true },
        location: { owner: { closureRequestedAt: null } },
      },
      select: {
        id: true,
        email: true,
        name: true,
        userId: true,
        user: { select: { email: true, name: true } },
        location: { select: { ownerId: true } },
      },
    });

    for (const tenant of tenants) {
      const email = normalizeEmail(tenant.email || tenant.user?.email);
      if (!email || !tenant.userId) continue;
      if (byEmail.has(email)) continue;
      const displayName = tenant.name?.trim() || tenant.user?.name?.trim() || "there";
      byEmail.set(email, {
        email,
        firstName: firstNameFrom(displayName),
        audience: "renters",
        userId: tenant.userId,
        tenantId: tenant.id,
        ownerId: tenant.location.ownerId,
      });
    }
  }

  return [...byEmail.values()].sort((a, b) => a.email.localeCompare(b.email));
}

type PlatformBroadcastPreview = {
  owners: number;
  renters: number;
  suspended: number;
  inactive: number;
  closed: number;
  total: number;
  sample: { email: string; audience: PlatformBroadcastAudience }[];
  recipients: { email: string; audience: PlatformBroadcastAudience; firstName: string }[];
};

export function summarizePlatformBroadcastRecipients(
  recipients: PlatformBroadcastRecipient[],
): PlatformBroadcastPreview {
  const count = (audience: PlatformBroadcastAudience) =>
    recipients.filter((r) => r.audience === audience).length;
  return {
    owners: count("owners"),
    renters: count("renters"),
    suspended: count("suspended"),
    inactive: count("inactive"),
    closed: count("closed"),
    total: recipients.length,
    sample: recipients.slice(0, 10).map((r) => ({ email: r.email, audience: r.audience })),
    recipients: recipients.map((r) => ({
      email: r.email,
      audience: r.audience,
      firstName: r.firstName,
    })),
  };
}

/** Resolve arbitrary emails to broadcast recipients (owners/tenants preferred). */
export async function resolvePlatformBroadcastEmails(
  emails: string[],
): Promise<PlatformBroadcastRecipient[]> {
  const wanted = [...new Set(emails.map((e) => normalizeEmail(e)).filter(Boolean))] as string[];
  if (!wanted.length) return [];

  const byEmail = new Map<string, PlatformBroadcastRecipient>();

  const owners = await prisma.salonOwner.findMany({
    where: {
      OR: [
        { email: { in: wanted, mode: "insensitive" } },
        { user: { email: { in: wanted, mode: "insensitive" } } },
      ],
    },
    select: ownerBillingSelect,
  });
  for (const owner of owners) {
    upsertOwnerRecipient(byEmail, owner, "owners");
  }

  const remaining = wanted.filter((e) => !byEmail.has(e));
  if (remaining.length) {
    const tenants = await prisma.tenant.findMany({
      where: {
        OR: [
          { email: { in: remaining, mode: "insensitive" } },
          { user: { email: { in: remaining, mode: "insensitive" } } },
        ],
      },
      select: {
        id: true,
        email: true,
        name: true,
        userId: true,
        user: { select: { email: true, name: true } },
        location: { select: { ownerId: true } },
      },
    });
    for (const tenant of tenants) {
      const email = normalizeEmail(tenant.email || tenant.user?.email);
      if (!email || !tenant.userId || byEmail.has(email)) continue;
      const displayName = tenant.name?.trim() || tenant.user?.name?.trim() || "there";
      byEmail.set(email, {
        email,
        firstName: firstNameFrom(displayName),
        audience: "renters",
        userId: tenant.userId,
        tenantId: tenant.id,
        ownerId: tenant.location.ownerId,
      });
    }
  }

  for (const email of wanted) {
    if (byEmail.has(email)) continue;
    byEmail.set(email, {
      email,
      firstName: "there",
      audience: "owners",
      userId: "",
    });
  }

  return [...byEmail.values()].sort((a, b) => a.email.localeCompare(b.email));
}
