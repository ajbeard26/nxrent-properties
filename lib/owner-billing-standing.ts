import type { OwnerWorkspaceStanding } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  getOwnerBillingEscalationPolicy,
} from "@/lib/owner-billing-escalation-policy";
import {
  isOwnerStripeSubscriptionDelinquent,
  resolveBillingHoldNote,
  shouldPlaceOwnerOnBillingHold,
  shouldRestoreOwnerFromAutoBillingHold,
  OVERDUE_SUBSCRIPTION_HOLD_NOTE,
  type OwnerBillingEscalationInput,
} from "@/lib/owner-billing-escalation";
import { isOwnerWorkspaceClosed } from "@/lib/owner-account-closure";
import { placeOwnerOnBillingHoldOnce } from "@/lib/owner-billing-hold-notify";
import type { OwnerSmsAlertRecipient } from "@/lib/sms";

type OwnerBillingStandingInput = OwnerBillingEscalationInput & OwnerSmsAlertRecipient & {
  id: string;
  email?: string | null;
  ownerName?: string | null;
  salonName?: string | null;
  closureRequestedAt?: Date | string | null;
};

export async function reconcileOwnerBillingStanding(input: OwnerBillingStandingInput): Promise<{
  workspaceStanding: OwnerWorkspaceStanding;
  workspaceStandingNote: string | null;
}> {
  // Durable owner lifecycle owns Stripe-backed subscriptions. Access checks must
  // never restore them using an inferred date or a tiny unrelated payment.
  const lifecycle = await prisma.ownerBillingSubscription.findUnique({ where: { currentOwnerId: input.id } });
  if (lifecycle) {
    const owner = await prisma.salonOwner.findUniqueOrThrow({ where: { id: input.id }, select: {
      workspaceStanding: true, workspaceStandingNote: true,
    } });
    if (owner.workspaceStanding === "ACTIVE" && ["on_hold", "suspended", "canceled"].includes(lifecycle.status)) {
      const workspaceStanding = lifecycle.status === "on_hold" ? "PAYMENT_REQUIRED" : "SUSPENDED";
      const workspaceStandingNote = `NXRENT subscription payment recovery: ${lifecycle.status === "canceled" ? "Subscription canceled. Select a new paid plan to reactivate." : lifecycle.status}`;
      const enforced = await prisma.salonOwner.updateMany({ where: { id: input.id, workspaceStanding: "ACTIVE", closureRequestedAt: null }, data: { workspaceStanding, workspaceStandingNote, workspaceStandingSetAt: new Date() } });
      if (enforced.count) return { workspaceStanding, workspaceStandingNote };
    }
    return owner;
  }
  const now = new Date();
  const policy = await getOwnerBillingEscalationPolicy(prisma);

  // Closed workspaces must not get hold/restore churn or owner billing emails.
  if (isOwnerWorkspaceClosed(input.closureRequestedAt)) {
    return {
      workspaceStanding: input.workspaceStanding,
      workspaceStandingNote: input.workspaceStandingNote ?? null,
    };
  }

  if (shouldRestoreOwnerFromAutoBillingHold(input, policy, now)) {
    await prisma.salonOwner.update({
      where: { id: input.id },
      data: {
        workspaceStanding: "ACTIVE",
        workspaceStandingNote: null,
        workspaceStandingSetAt: new Date(),
      },
    });
    return { workspaceStanding: "ACTIVE", workspaceStandingNote: null };
  }

  if (
    input.workspaceStanding === "ACTIVE" &&
    shouldPlaceOwnerOnBillingHold(input, policy, now)
  ) {
    const note = isOwnerStripeSubscriptionDelinquent(input.stripeSubscriptionStatus)
      ? OVERDUE_SUBSCRIPTION_HOLD_NOTE
      : resolveBillingHoldNote(input, now);
    const placed = await placeOwnerOnBillingHoldOnce({
      ownerId: input.id,
      note,
      email: input.email,
      ownerName: input.ownerName,
      salonName: input.salonName,
      smsOwner: input,
    });
    if (!placed.placed) {
      return {
        workspaceStanding: input.workspaceStanding,
        workspaceStandingNote: input.workspaceStandingNote ?? null,
      };
    }
    return { workspaceStanding: "PAYMENT_REQUIRED", workspaceStandingNote: note };
  }

  return {
    workspaceStanding: input.workspaceStanding,
    workspaceStandingNote: input.workspaceStandingNote ?? null,
  };
}

;
