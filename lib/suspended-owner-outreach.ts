import "server-only";

import { DEMO_EMAIL_DOMAIN } from "@/lib/demo-sandbox";
import { prisma } from "@/lib/prisma";
import {
  isDirectoryBillingOutreachStanding,
  type DirectoryStandingOwner,
} from "@/lib/admin-directory-standing";
import type { PlatformBroadcastRecipient } from "@/lib/platform-broadcast";

export { SUSPENDED_OWNER_OUTREACH_DEFAULTS } from "@/lib/suspended-owner-outreach-shared";

const ownerSelect = {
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
  user: { select: { email: true, name: true, isActive: true } },
} as const;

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

function ownersToRecipients(
  owners: {
    id: string;
    email: string;
    name: string | null;
    salonName: string | null;
    userId: string | null;
    user: { email: string | null; name: string | null; isActive: boolean } | null;
  }[],
): PlatformBroadcastRecipient[] {
  const byEmail = new Map<string, PlatformBroadcastRecipient>();

  for (const owner of owners) {
    const email = normalizeEmail(owner.email || owner.user?.email);
    if (!email || !owner.userId) continue;
    const displayName =
      owner.name?.trim() || owner.user?.name?.trim() || owner.salonName?.trim() || "there";
    byEmail.set(email, {
      email,
      firstName: firstNameFrom(displayName),
      audience: "owners",
      userId: owner.userId,
      ownerId: owner.id,
    });
  }

  return [...byEmail.values()].sort((a, b) => a.email.localeCompare(b.email));
}

async function loadSuspendedOutreachOwners(ownerIds?: string[]) {
  const ids = ownerIds?.map((id) => id.trim()).filter(Boolean);
  const rows = await prisma.salonOwner.findMany({
    where: {
      closureRequestedAt: null,
      userId: { not: null },
      ...(ids?.length ? { id: { in: ids } } : {}),
    },
    select: ownerSelect,
    orderBy: { salonName: "asc" },
  });

  return rows.filter((row) => isDirectoryBillingOutreachStanding(toStandingOwner(row)));
}

/** Preview: count + sample of billing-suspended / no-plan / pay-hold owners. */
export async function previewSuspendedOwnerRecipients(opts?: {
  ownerIds?: string[];
}): Promise<{ total: number; recipients: PlatformBroadcastRecipient[] }> {
  const matched = await loadSuspendedOutreachOwners(opts?.ownerIds);
  const recipients = ownersToRecipients(matched);
  return { total: recipients.length, recipients: recipients.slice(0, 8) };
}

export async function listSuspendedOwnerRecipients(opts?: {
  ownerIds?: string[];
}): Promise<PlatformBroadcastRecipient[]> {
  const matched = await loadSuspendedOutreachOwners(opts?.ownerIds);
  return ownersToRecipients(matched);
}

export function summarizeSuspendedOwnerRecipients(
  recipients: PlatformBroadcastRecipient[],
  total?: number,
) {
  return {
    total: total ?? recipients.length,
    sample: recipients.slice(0, 8).map((r) => ({
      email: r.email,
      firstName: r.firstName,
      ownerId: r.ownerId,
    })),
  };
}
