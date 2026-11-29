import type { PrismaClient } from "@/generated/prisma/client";
import type Stripe from "stripe";
import { getPlatformStripe } from "@/lib/stripe-server";
import {
  snapshotConnectedStripeReadiness,
  snapshotPlatformStripeReadiness,
  type ConnectedAccountReadiness,
  type PlatformStripeReadiness,
} from "@/lib/stripe-readiness-snapshot";
import {
  paymentProviderCountryMismatchMessage,
  providerCountryMatchesSalon,
} from "@/lib/payment-provider-locale";
import { normalizeWorkspaceCountry } from "@/lib/workspace-locale";

type OwnerStripeConnectSyncResult = {
  paymentMode: "OWNER_DIRECT" | "PLATFORM_COLLECT";
  stripeConnectAccountId: string | null;
  stripeConnectChargesEnabled: boolean;
  stripeConnectPayoutsEnabled: boolean;
  stripeConnectReady: boolean;
  stripeConnectOnboardingRequired: boolean;
  platform?: PlatformStripeReadiness | null;
  connectedLive?: ConnectedAccountReadiness | null;
  /** When no Connect account, null (not applicable). */
  transfersReady?: boolean | null;
  error?: string;
};

export async function syncStripeConnectOwner(
  db: PrismaClient,
  stripe: Stripe,
  ownerId: string,
  opts: { includePlatformSnapshot: boolean },
): Promise<OwnerStripeConnectSyncResult> {
  const owner = await db.salonOwner.findUnique({
    where: { id: ownerId },
    select: {
      paymentMode: true,
      country: true,
      stripeConnectAccountId: true,
      stripeConnectChargesEnabled: true,
      stripeConnectPayoutsEnabled: true,
    },
  });
  const salonCountry = normalizeWorkspaceCountry(owner?.country) ?? "US";

  const paymentMode = owner?.paymentMode === "PLATFORM_COLLECT" ? "PLATFORM_COLLECT" : "OWNER_DIRECT";

  let platform: PlatformStripeReadiness | null = null;
  if (opts.includePlatformSnapshot) {
    try {
      platform = await snapshotPlatformStripeReadiness(stripe);
    } catch {
      platform = null;
    }
  }

  const accountId = owner?.stripeConnectAccountId?.trim() ?? "";
  if (!accountId) {
    return {
      paymentMode,
      stripeConnectAccountId: null,
      stripeConnectChargesEnabled: false,
      stripeConnectPayoutsEnabled: false,
      stripeConnectReady: false,
      stripeConnectOnboardingRequired: paymentMode === "PLATFORM_COLLECT",
      platform,
      connectedLive: null,
      transfersReady: null,
    };
  }

  try {
    const live = await snapshotConnectedStripeReadiness(stripe, accountId);
    await db.salonOwner.update({
      where: { id: ownerId },
      data: {
        stripeConnectChargesEnabled: live.chargesEnabled,
        stripeConnectPayoutsEnabled: live.payoutsEnabled,
      },
    });
    const transfersReady = live.transfersCapability === "active";
    const countryOk = !live.country || providerCountryMatchesSalon(salonCountry, live.country);
    const ready = live.chargesEnabled && live.payoutsEnabled && countryOk;
    return {
      paymentMode,
      stripeConnectAccountId: accountId,
      stripeConnectChargesEnabled: live.chargesEnabled,
      stripeConnectPayoutsEnabled: live.payoutsEnabled,
      stripeConnectReady: ready,
      stripeConnectOnboardingRequired: paymentMode === "PLATFORM_COLLECT" && !ready,
      platform,
      connectedLive: live,
      transfersReady,
      ...(!countryOk
        ? { error: paymentProviderCountryMismatchMessage(salonCountry) }
        : {}),
    };
  } catch {
    return {
      paymentMode,
      stripeConnectAccountId: accountId,
      stripeConnectChargesEnabled: owner?.stripeConnectChargesEnabled ?? false,
      stripeConnectPayoutsEnabled: owner?.stripeConnectPayoutsEnabled ?? false,
      stripeConnectReady:
        Boolean(owner?.stripeConnectChargesEnabled) && Boolean(owner?.stripeConnectPayoutsEnabled),
      stripeConnectOnboardingRequired:
        paymentMode === "PLATFORM_COLLECT" &&
        (!owner?.stripeConnectChargesEnabled || !owner?.stripeConnectPayoutsEnabled),
      platform,
      connectedLive: null,
      transfersReady: null,
      error: "Could not refresh Stripe account status.",
    };
  }
}

type ConnectOwnerRow = {
  paymentMode: string;
  stripeConnectAccountId: string | null;
  stripeConnectChargesEnabled: boolean;
  stripeConnectPayoutsEnabled: boolean;
};

/** Live-sync Connect flags before gating renter checkout (avoids stale DB after Stripe onboarding). */
export async function refreshOwnerStripeConnectForCheckout<T extends ConnectOwnerRow>(
  db: PrismaClient,
  ownerId: string,
  owner: T,
): Promise<T> {
  if (owner.paymentMode !== "PLATFORM_COLLECT" || !owner.stripeConnectAccountId?.trim()) {
    return owner;
  }
  const stripe = await getPlatformStripe();
  if (!stripe) return owner;
  try {
    const synced = await syncStripeConnectOwner(db, stripe, ownerId, { includePlatformSnapshot: false });
    return {
      ...owner,
      stripeConnectAccountId: synced.stripeConnectAccountId,
      stripeConnectChargesEnabled: synced.stripeConnectChargesEnabled,
      stripeConnectPayoutsEnabled: synced.stripeConnectPayoutsEnabled,
    };
  } catch {
    return owner;
  }
}
