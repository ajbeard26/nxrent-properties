import { prisma } from "@/lib/prisma";
import { sendOwnerSuspendedByAdminEmail } from "@/lib/email";
import { isOwnerEligibleForHoldEscalation } from "@/lib/owner-billing-escalation";
import {
  buildAutoSuspendAfterHoldNote,
  getOwnerBillingEscalationPolicy,
} from "@/lib/owner-billing-escalation-policy";
import { sendOwnerAlertSms } from "@/lib/sms";

/**
 * Auto-escalate PAYMENT_REQUIRED → SUSPENDED for automated billing holds past the
 * configured on-hold window. Callable from cron API or scripts.
 */
export async function runPaymentHoldEscalate(): Promise<{
  checked: number;
  escalated: number;
  errors: { ownerId: string; error: string }[];
  policy: { daysOnHoldBeforeSuspend: number };
}> {
  const now = new Date();
  const policy = await getOwnerBillingEscalationPolicy(prisma);
  const suspendNote = buildAutoSuspendAfterHoldNote(policy.daysOnHoldBeforeSuspend);

  const onHold = await prisma.salonOwner.findMany({
    where: { billingSubscriptions: { none: {} }, workspaceStanding: "PAYMENT_REQUIRED", closureRequestedAt: null },
    select: {
      id: true,
      name: true,
      salonName: true,
      createdAt: true,
      referralCreditBalanceMonths: true,
      ownerSubscriptionNextChargeAt: true,
      stripeSubscriptionStatus: true,
      workspaceStanding: true,
      workspaceStandingNote: true,
      workspaceStandingSetAt: true,
      ownerSmsPhone: true,
      ownerSmsAlertsEnabled: true,
      ownerSmsPaymentReceivedEnabled: true,
      ownerSmsBillingEnabled: true,
      ownerSmsConsentAt: true,
      user: { select: { email: true } },
    },
  });

  const toEscalate = onHold.filter((owner) =>
    isOwnerEligibleForHoldEscalation(owner, policy, now),
  );

  const escalated: string[] = [];
  const errors: { ownerId: string; error: string }[] = [];

  for (const owner of toEscalate) {
    try {
      const claimed = await prisma.salonOwner.updateMany({
        where: {
          id: owner.id,
          workspaceStanding: "PAYMENT_REQUIRED",
          closureRequestedAt: null,
        },
        data: {
          workspaceStanding: "SUSPENDED",
          workspaceStandingNote: suspendNote,
          workspaceStandingSetAt: new Date(),
        },
      });
      if (claimed.count !== 1) continue;
      escalated.push(owner.id);

      const email = owner.user?.email;
      if (email) {
        try {
          await sendOwnerSuspendedByAdminEmail({
            to: email,
            ownerName: owner.name ?? "there",
            salonName: owner.salonName ?? owner.name ?? "your workspace",
            note: suspendNote,
            ownerId: owner.id,
          });
        } catch (e) {
          errors.push({
            ownerId: owner.id,
            error: e instanceof Error ? e.message : "suspension email failed",
          });
        }
      }
      try {
        await sendOwnerAlertSms({
          owner,
          category: "billing",
          respectQuietHours: true,
          type: "sms_owner_workspace_suspended",
          body: `NXRENT: ${owner.salonName ?? "your workspace"} was suspended after ${policy.daysOnHoldBeforeSuspend} ${policy.daysOnHoldBeforeSuspend === 1 ? "day" : "days"} on payment hold. Pay the plan to restore access.`,
        });
      } catch (e) {
        errors.push({
          ownerId: owner.id,
          error: e instanceof Error ? e.message : "suspension text failed",
        });
      }
    } catch (e) {
      errors.push({
        ownerId: owner.id,
        error: e instanceof Error ? e.message : "escalation failed",
      });
    }
  }

  return {
    checked: onHold.length,
    escalated: escalated.length,
    errors,
    policy: { daysOnHoldBeforeSuspend: policy.daysOnHoldBeforeSuspend },
  };
}
