import "server-only";

import { prisma } from "@/lib/prisma";
import { customerEmailHash } from "@/lib/customer-eligibility";
import { introductoryPromotionBlocked } from "@/lib/customer-eligibility-policy";

export function normalizeFoundingBlockEmail(email: string | null | undefined): string {
  return email?.trim().toLowerCase() ?? "";
}

/**
 * Persist a former owner email for Ops Registry + founding 50% blocklist.
 * Survives workspace purge (separate table, not cascaded from SalonOwner).
 */
export async function recordFoundingOfferBlock(input: {
  email: string | null | undefined;
  ownerId?: string | null;
  salonName?: string | null;
  reason?: string;
}): Promise<void> {
  const email = normalizeFoundingBlockEmail(input.email);
  if (!email) return;

  const nextReason = input.reason?.trim() || "workspace_closed";
  const nextOwnerId = input.ownerId?.trim() || null;
  const nextSalon = input.salonName?.trim() || null;

  const existing = await prisma.foundingOfferBlock.findUnique({
    where: { email },
    select: { reason: true, ownerId: true, salonName: true },
  });

  // Keep a more specific prior reason (e.g. inactive_cleanup) over a generic purge tag.
  const preserveReason =
    existing?.reason &&
    existing.reason !== "account_purged" &&
    nextReason === "account_purged";

  await prisma.foundingOfferBlock.upsert({
    where: { email },
    create: {
      email,
      ownerId: nextOwnerId,
      salonName: nextSalon,
      reason: nextReason,
    },
    update: {
      ownerId: nextOwnerId || existing?.ownerId || null,
      salonName: nextSalon || existing?.salonName || null,
      reason: preserveReason ? existing!.reason : nextReason,
    },
  });
}

export async function isFoundingOfferBlocked(email: string | null | undefined): Promise<boolean> {
  const normalized = normalizeFoundingBlockEmail(email);
  if (!normalized) return false;
  const eligibility = await prisma.customerEligibility.findUnique({ where: { emailHash: customerEmailHash(normalized) } });
  if (eligibility) return introductoryPromotionBlocked(eligibility, new Date());
  const row = await prisma.foundingOfferBlock.findUnique({
    where: { email: normalized },
    select: { id: true },
  });
  if (row) return true;

  // Closures from before the blocklist existed
  const closedOwner = await prisma.salonOwner.findFirst({
    where: { email: normalized, closureRequestedAt: { not: null } },
    select: { id: true, salonName: true, name: true },
  });
  if (closedOwner) {
    await recordFoundingOfferBlock({
      email: normalized,
      ownerId: closedOwner.id,
      salonName: closedOwner.salonName || closedOwner.name,
      reason: "workspace_closed",
    });
    return true;
  }

  return false;
}
