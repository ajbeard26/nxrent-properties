import "server-only";

import { DEMO_EMAIL_DOMAIN } from "@/lib/demo-sandbox";
import { inactiveOwnerCutoffDate } from "@/lib/inactive-owner-outreach-shared";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import type { PlatformBroadcastRecipient } from "@/lib/platform-broadcast";

export { INACTIVE_OWNER_OUTREACH_DEFAULTS } from "@/lib/inactive-owner-outreach-shared";

function inactiveOwnerWhere(opts: { inactiveDays: number; ownerIds?: string[] }): Prisma.SalonOwnerWhereInput {
  const cutoff = inactiveOwnerCutoffDate(opts.inactiveDays);
  const ownerIds = opts.ownerIds?.map((id) => id.trim()).filter(Boolean);
  return {
    closureRequestedAt: null,
    userId: { not: null },
    user: {
      isActive: true,
      OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: cutoff } }],
    },
    ...(ownerIds?.length ? { id: { in: ownerIds } } : {}),
  };
}

const inactiveOwnerSelect = {
  id: true,
  email: true,
  name: true,
  salonName: true,
  userId: true,
  user: { select: { email: true, name: true } },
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

function ownersToRecipients(
  owners: {
    id: string;
    email: string;
    name: string | null;
    salonName: string | null;
    userId: string | null;
    user: { email: string | null; name: string | null } | null;
  }[],
): PlatformBroadcastRecipient[] {
  const byEmail = new Map<string, PlatformBroadcastRecipient>();

  for (const owner of owners) {
    const email = normalizeEmail(owner.email || owner.user?.email);
    if (!email || !owner.userId) continue;
    const displayName = owner.name?.trim() || owner.user?.name?.trim() || owner.salonName?.trim() || "there";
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

/** Preview: count + small sample without loading every inactive owner. */
export async function previewInactiveOwnerRecipients(opts: {
  inactiveDays: number;
  ownerIds?: string[];
}): Promise<{ total: number; recipients: PlatformBroadcastRecipient[] }> {
  const where = inactiveOwnerWhere(opts);
  const [total, sampleRows] = await Promise.all([
    prisma.salonOwner.count({ where }),
    prisma.salonOwner.findMany({
      where,
      select: inactiveOwnerSelect,
      orderBy: { salonName: "asc" },
      take: 24,
    }),
  ]);
  return { total, recipients: ownersToRecipients(sampleRows).slice(0, 8) };
}

export async function listInactiveOwnerRecipients(opts: {
  inactiveDays: number;
  ownerIds?: string[];
}): Promise<PlatformBroadcastRecipient[]> {
  const owners = await prisma.salonOwner.findMany({
    where: inactiveOwnerWhere(opts),
    select: inactiveOwnerSelect,
    orderBy: { salonName: "asc" },
  });
  return ownersToRecipients(owners);
}

export function summarizeInactiveOwnerRecipients(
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
