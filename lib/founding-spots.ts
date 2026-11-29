import "server-only";

import { prisma } from "@/lib/prisma";
import { DEMO_EMAIL_DOMAIN } from "@/lib/demo-sandbox";
import { SIGNUP_STATUS_PENDING_EMAIL } from "@/lib/signup-status";
import { isFoundingOfferBlocked } from "@/lib/founding-offer-block";

export const FOUNDING_LIMIT = 25;
export const FOUNDING_DISCOUNT_PERCENT = 50;

/** Salon workspaces that claimed a founding spot (verified / active only). */
export async function countFoundingClaimedOwners() {
  return prisma.salonOwner.count({
    where: {
      foundingDiscountApplied: true,
      NOT: [
        { email: { endsWith: DEMO_EMAIL_DOMAIN } },
        { AND: [{ isGuidedSandbox: true }, { sandboxConvertedAt: null }] },
        { user: { signupStatus: SIGNUP_STATUS_PENDING_EMAIL } },
        // Legacy pending rows before signupStatus existed
        {
          user: {
            ownerEmailVerifiedAt: null,
            ownerVerifyCodeHash: { not: null },
          },
        },
      ],
    },
  });
}

export function foundingSpotsFromClaimed(claimed: number) {
  return {
    limit: FOUNDING_LIMIT,
    discountPercent: FOUNDING_DISCOUNT_PERCENT,
    used: Math.min(claimed, FOUNDING_LIMIT),
    remaining: Math.max(FOUNDING_LIMIT - claimed, 0),
    active: claimed < FOUNDING_LIMIT,
  };
}

/**
 * Apply founding discount after email verification (or when verification is off at signup).
 * Pending accounts must not lock founding inventory.
 */
export async function claimFoundingDiscountIfEligible(ownerId: string, email: string): Promise<boolean> {
  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: { foundingDiscountApplied: true },
  });
  if (!owner || owner.foundingDiscountApplied) return false;
  if (await isFoundingOfferBlocked(email)) return false;
  const claimed = await countFoundingClaimedOwners();
  if (claimed >= FOUNDING_LIMIT) return false;
  await prisma.salonOwner.update({
    where: { id: ownerId },
    data: {
      foundingDiscountApplied: true,
      foundingDiscountPercent: FOUNDING_DISCOUNT_PERCENT,
    },
  });
  return true;
}
