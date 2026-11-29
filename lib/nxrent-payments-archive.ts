import type Stripe from "stripe";
import type { OwnerPaymentMode } from "@/lib/payment-options";
import {
  loadStripeConnectPayoutSnapshot,
  type StripeConnectPayoutSnapshot,
} from "@/lib/stripe-connect-payouts";

type NxrentPaymentsArchiveOwner = {
  paymentMode: OwnerPaymentMode;
  nxrentPaymentsTermsAcceptedAt: Date | string | null;
  stripeConnectAccountId: string | null;
};

export type NxrentPaymentsArchiveState = {
  /** Owner participated in NXRENT Payments (activated or still on legacy platform collect). */
  qualifies: boolean;
  /** Archive UI and payout APIs stay available while migration or funds are in flight. */
  open: boolean;
  migrationRequired: boolean;
  pendingCents: number | null;
  availableCents: number | null;
};

export function nxrentConnectSnapshotHasOpenActivity(snapshot: StripeConnectPayoutSnapshot): boolean {
  if (snapshot.availableCents > 0 || snapshot.pendingCents > 0) return true;
  return snapshot.recentPayouts.some(
    (payout) => payout.status === "pending" || payout.status === "in_transit",
  );
}

export function ownerQualifiesForNxrentPaymentsArchive(owner: NxrentPaymentsArchiveOwner): boolean {
  const migrationRequired = owner.paymentMode === "PLATFORM_COLLECT";
  if (migrationRequired && owner.stripeConnectAccountId?.trim()) return true;
  return Boolean(owner.nxrentPaymentsTermsAcceptedAt);
}

/** Resolve whether legacy NXRENT Payments history should remain visible. */
export async function resolveNxrentPaymentsArchiveState(
  owner: NxrentPaymentsArchiveOwner,
  stripe: Stripe | null,
): Promise<NxrentPaymentsArchiveState> {
  const migrationRequired = owner.paymentMode === "PLATFORM_COLLECT";
  const qualifies = ownerQualifiesForNxrentPaymentsArchive(owner);

  if (!qualifies) {
    return {
      qualifies: false,
      open: false,
      migrationRequired,
      pendingCents: null,
      availableCents: null,
    };
  }

  const accountId = owner.stripeConnectAccountId?.trim();
  if (!accountId) {
    return {
      qualifies: true,
      open: migrationRequired || Boolean(owner.nxrentPaymentsTermsAcceptedAt),
      migrationRequired,
      pendingCents: null,
      availableCents: null,
    };
  }

  if (!stripe) {
    return {
      qualifies: true,
      open: true,
      migrationRequired,
      pendingCents: null,
      availableCents: null,
    };
  }

  try {
    const snapshot = await loadStripeConnectPayoutSnapshot(stripe, accountId);
    const hasOpenActivity = nxrentConnectSnapshotHasOpenActivity(snapshot);
    return {
      qualifies: true,
      open: migrationRequired || hasOpenActivity,
      migrationRequired,
      pendingCents: snapshot.pendingCents,
      availableCents: snapshot.availableCents,
    };
  } catch {
    return {
      qualifies: true,
      open: true,
      migrationRequired,
      pendingCents: null,
      availableCents: null,
    };
  }
}

export function ownerCanAccessNxrentPaymentsArchive(state: NxrentPaymentsArchiveState): boolean {
  return state.qualifies && state.open;
}
