import "server-only";

import type { PlanTier, Prisma } from "@/generated/prisma/client";
import crypto from "crypto";
import {
  getReferralWindow,
  REFERRAL_MAX_FREE_MONTHS_PER_YEAR,
  REFERRAL_SIGNUP_DISCOUNT,
} from "@/lib/referral-constants";
import { normalizeWorkspaceType, type WorkspaceType } from "@/lib/workspace-types";
import {
  defaultCurrencyForCountry,
  defaultTimeZoneForCountry,
  resolveSignupLocale,
  type WorkspaceCurrency,
} from "@/lib/workspace-locale";
import type { WorkspaceCountry } from "@/lib/address-regions";
import { normalizeBillingInterval, type BillingInterval } from "@/lib/billing-interval";
import { SAAS_BILLING_TERMS_VERSION } from "@/lib/saas-billing-terms";
import { customerEmailHash } from "@/lib/customer-eligibility";
import { introductoryPromotionBlocked } from "@/lib/customer-eligibility-policy";

const FOUNDING_DISCOUNT_PERCENT = 50;

type ReferrerOwnerRef = {
  id: string;
  name: string | null;
  inviteCode: string | null;
};

type ProvisionOwnerWorkspaceInput = {
  userId: string;
  email: string;
  ownerName: string;
  salonName: string;
  workspaceType?: WorkspaceType;
  selectedPlan: PlanTier;
  billingInterval?: BillingInterval | string;
  foundingApplied: boolean;
  normalizedReferralCode?: string;
  referrerOwner?: ReferrerOwnerRef | null;
  country?: WorkspaceCountry | string;
  currency?: WorkspaceCurrency | string;
  timeZone?: string;
  billingTermsAccepted?: boolean;
};

export function canUpgradeRenterToOwner(user: {
  role: string;
  salonOwner?: { id: string } | null;
  tenant?: { id: string } | null;
} | null): boolean {
  if (!user) return false;
  if (user.salonOwner) return false;
  if (user.role !== "TENANT") return false;
  return Boolean(user.tenant?.id);
}

async function applyReferralOnSignup(
  tx: Prisma.TransactionClient,
  opts: {
    normalizedEmail: string;
    normalizedReferralCode: string;
    referrerOwner: ReferrerOwnerRef;
    createdOwnerId: string;
  },
) {
  const { start, end } = getReferralWindow();

  const earnedThisYear = await tx.referral.aggregate({
    where: {
      referrerOwnerId: opts.referrerOwner.id,
      status: "ACTIVATED",
      activatedAt: { gte: start, lt: end },
    },
    _sum: { rewardMonths: true },
  });

  const rewardMonths =
    (earnedThisYear._sum.rewardMonths || 0) < REFERRAL_MAX_FREE_MONTHS_PER_YEAR ? 1 : 0;

  const pendingInvite = await tx.referral.findFirst({
    where: {
      referrerOwnerId: opts.referrerOwner.id,
      inviteCode: opts.normalizedReferralCode,
      inviteeEmail: opts.normalizedEmail,
      status: "PENDING",
    },
    orderBy: { createdAt: "desc" },
  });

  if (pendingInvite) {
    await tx.referral.update({
      where: { id: pendingInvite.id },
      data: {
        referredOwnerId: opts.createdOwnerId,
        status: "ACTIVATED",
        rewardMonths,
        capApplied: rewardMonths === 0,
        activatedAt: new Date(),
      },
    });
  } else {
    await tx.referral.create({
      data: {
        referrerOwnerId: opts.referrerOwner.id,
        referredOwnerId: opts.createdOwnerId,
        inviteCode: opts.normalizedReferralCode,
        inviteeEmail: opts.normalizedEmail,
        status: "ACTIVATED",
        rewardMonths,
        signupDiscountAmount: REFERRAL_SIGNUP_DISCOUNT,
        capApplied: rewardMonths === 0,
        activatedAt: new Date(),
      },
    });
  }

  if (rewardMonths > 0) {
    await tx.salonOwner.update({
      where: { id: opts.referrerOwner.id },
      data: { referralCreditBalanceMonths: { increment: rewardMonths } },
    });
  }

  return rewardMonths;
}

/** Attach a new salon owner workspace to an existing user (e.g. renter upgrading to owner). */
export async function provisionOwnerWorkspaceForUser(
  tx: Prisma.TransactionClient,
  input: ProvisionOwnerWorkspaceInput,
) {
  const normalizedEmail = input.email.trim().toLowerCase();
  const normalizedReferralCode = String(input.normalizedReferralCode || "").trim().toUpperCase();

  await tx.user.update({
    where: { id: input.userId },
    data: {
      role: "OWNER",
      name: input.ownerName,
    },
  });

  const locale = resolveSignupLocale({
    country: input.country,
    currency: input.currency,
    timeZone: input.timeZone,
  });
  const country = locale.ok ? locale.country : "US";
  const currency = locale.ok ? locale.currency : defaultCurrencyForCountry(country);
  const timeZone = locale.ok ? locale.timeZone : defaultTimeZoneForCountry(country);

  const eligibility = await tx.customerEligibility.findFirst({ where: { OR: [{ authUserId: input.userId }, { emailHash: customerEmailHash(normalizedEmail) }], expiresAt: { gt: new Date() } }, orderBy: { introRedeemedAt: { sort: "desc", nulls: "last" } } });
  const foundingApplied = input.foundingApplied && !introductoryPromotionBlocked(eligibility, new Date());
  const createdOwner = await tx.salonOwner.create({
    data: {
      email: normalizedEmail,
      name: input.ownerName,
      userId: input.userId,
      salonName: input.salonName,
      workspaceType: normalizeWorkspaceType(input.workspaceType),
      country,
      currency,
      timeZone,
      selectedPlan: input.selectedPlan,
      billingInterval: normalizeBillingInterval(input.billingInterval),
      foundingDiscountApplied: foundingApplied,
      foundingDiscountPercent: foundingApplied ? FOUNDING_DISCOUNT_PERCENT : 0,
      inviteCode: `NX${crypto.randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`,
      referralDiscountAmount: input.referrerOwner ? REFERRAL_SIGNUP_DISCOUNT : 0,
      ...(input.billingTermsAccepted
        ? {
            saasBillingTermsAcceptedAt: new Date(),
            saasBillingTermsVersion: SAAS_BILLING_TERMS_VERSION,
          }
        : {}),
    },
  });

  await tx.location.create({
    data: {
      name: `${input.salonName} Location 1`,
      ownerId: createdOwner.id,
    },
  });

  let rewardMonths = 0;
  let referralApplied = false;

  if (input.referrerOwner?.id && normalizedReferralCode) {
    rewardMonths = await applyReferralOnSignup(tx, {
      normalizedEmail,
      normalizedReferralCode,
      referrerOwner: input.referrerOwner,
      createdOwnerId: createdOwner.id,
    });
    referralApplied = true;
  }

  return { owner: createdOwner, rewardMonths, referralApplied };
}
