import { prisma } from "@/lib/prisma";
import { persistOwnerSnapshot } from "@/lib/owner-data-snapshot";
import { scheduleOwnerSubscriptionEndOfPeriod } from "@/lib/owner-closure-billing";
import {
  OWNER_PURGE_DAYS,
  OWNER_REACTIVATION_DAYS,
  reactivationDeadline,
  scheduledPurgeAt,
} from "@/lib/owner-account-closure";
import { recordFoundingOfferBlock } from "@/lib/founding-offer-block";
import { sendOwnerWorkspaceClosedEmail } from "@/lib/email";
import type { OwnerWorkspaceClosureReason } from "@/lib/owner-workspace-closure-reason";

type ScheduleOwnerWorkspaceClosureResult =
  | {
      ok: true;
      closureAt: Date;
      reactivationDays: number;
      purgeDays: number;
      reactivateBefore: string;
      scheduledPurgeAt: string;
      subscriptionEndsAt: string | null;
      billingNote: string;
      renterPortalsDisabled: number;
      closureReason: OwnerWorkspaceClosureReason;
      closedEmailSent: boolean;
      closedEmailError: string | null;
    }
  | { ok: false; error: string; status: number };

type ScheduleOwnerWorkspaceClosureUser = {
  id: string;
  salonOwner: {
    id: string;
    userId: string | null;
    email?: string | null;
    salonName?: string | null;
    name?: string | null;
    closureRequestedAt: Date | null;
  };
};

/**
 * Renter portal User ids linked to tenants under this salon owner.
 * - Closure: include all linked portals (turn everyone off).
 * - Reactivation: omit INACTIVE/moved-out renters so move-out lockout is preserved.
 */
export async function renterPortalUserIdsForOwner(
  ownerId: string,
  opts?: { excludeInactive?: boolean },
): Promise<string[]> {
  const tenants = await prisma.tenant.findMany({
    where: {
      location: { ownerId },
      userId: { not: null },
      ...(opts?.excludeInactive ? { status: { not: "INACTIVE" } } : {}),
    },
    select: { userId: true },
  });
  return [
    ...new Set(
      tenants
        .map((t) => t.userId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
}

export async function scheduleOwnerWorkspaceClosure(
  user: ScheduleOwnerWorkspaceClosureUser,
  opts?: {
    adminBypassPrimaryCheck?: boolean;
    reason?: OwnerWorkspaceClosureReason;
    /** Default true — notify the owner that founding 50% is lost. */
    sendClosedEmail?: boolean;
  },
): Promise<ScheduleOwnerWorkspaceClosureResult> {
  const primaryUserId = user.salonOwner.userId;
  if (!opts?.adminBypassPrimaryCheck) {
    if (!primaryUserId || primaryUserId !== user.id) {
      return {
        ok: false,
        error: "Only the primary salon account holder can close this workspace.",
        status: 403,
      };
    }
  }

  if (user.salonOwner.closureRequestedAt) {
    return { ok: false, error: "Account closure is already scheduled.", status: 400 };
  }

  const closureReason: OwnerWorkspaceClosureReason =
    opts?.reason ?? (opts?.adminBypassPrimaryCheck ? "ADMIN_CLOSE" : "OWNER_REQUESTED");
  const sendClosedEmail = opts?.sendClosedEmail !== false;

  const ownerId = user.salonOwner.id;
  try {
    await persistOwnerSnapshot(ownerId);
  } catch (e) {
    console.error("scheduleOwnerWorkspaceClosure snapshot failed", e);
    return {
      ok: false,
      error: "Could not create a backup snapshot. Try again or contact support.",
      status: 500,
    };
  }

  // Legacy/admin closures honor their existing reversible policy and stop
  // renewals at the real provider period end. Refunds require separate approval.
  const billing = await scheduleOwnerSubscriptionEndOfPeriod(ownerId);
  if (!billing.ok) {
    return {
      ok: false,
      error: billing.error ?? "Could not cancel the Stripe subscription. Try again or contact support.",
      status: 502,
    };
  }

  const teamRows = await prisma.ownerTeamMember.findMany({
    where: { ownerId },
    select: { userId: true },
  });
  const renterUserIds = await renterPortalUserIdsForOwner(ownerId);
  const userIds = [
    primaryUserId,
    ...teamRows.map((t) => t.userId),
    ...renterUserIds,
  ].filter((id): id is string => Boolean(id));

  const ownerRow = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: { email: true, salonName: true, name: true, user: { select: { email: true } } },
  });

  const closureAt = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.salonOwner.update({
      where: { id: ownerId },
      data: { closureRequestedAt: closureAt, closureReason },
    });
    if (userIds.length) {
      await tx.user.updateMany({
        where: { id: { in: userIds } },
        data: { isActive: false, sessionVersion: { increment: 1 } },
      });
    }
  });

  // Block founding 50% forever for this email (survives purge).
  try {
    await recordFoundingOfferBlock({
      email: ownerRow?.email || ownerRow?.user?.email || user.salonOwner.email,
      ownerId,
      salonName: ownerRow?.salonName || user.salonOwner.salonName || ownerRow?.name || null,
      reason:
        closureReason === "INACTIVE_CLEANUP" ? "inactive_cleanup" : "workspace_closed",
    });
  } catch (e) {
    console.error("scheduleOwnerWorkspaceClosure founding block failed", ownerId, e);
  }

  let closedEmailSent = false;
  let closedEmailError: string | null = null;
  if (sendClosedEmail) {
    const to =
      ownerRow?.user?.email?.trim() ||
      ownerRow?.email?.trim() ||
      user.salonOwner.email?.trim() ||
      "";
    if (to) {
      try {
        const send = await sendOwnerWorkspaceClosedEmail({
          to,
          ownerName: ownerRow?.name || user.salonOwner.name || "there",
          salonName:
            ownerRow?.salonName ||
            user.salonOwner.salonName ||
            ownerRow?.name ||
            "your workspace",
          ownerId,
          reactivationDays: OWNER_REACTIVATION_DAYS,
          purgeDays: OWNER_PURGE_DAYS,
          reason: closureReason,
        });
        closedEmailSent = send.ok;
        if (!send.ok) closedEmailError = send.error || "Email not sent";
      } catch (e) {
        console.error("scheduleOwnerWorkspaceClosure closed email failed", ownerId, e);
        closedEmailError = "Email not sent";
      }
    } else {
      closedEmailError = "No email on file";
    }
  }

  const refundUsd = typeof billing.refundUsd === "number" ? billing.refundUsd : 0;
  const daysLeft = typeof billing.daysLeft === "number" ? billing.daysLeft : 0;
  const billingNote =
    refundUsd > 0
      ? `Stripe subscription canceled. Prorated refund of $${refundUsd.toFixed(2)} for ${daysLeft} unused day${daysLeft === 1 ? "" : "s"} until renewal.`
      : billing.skipped
        ? "No active Stripe subscription to cancel."
        : "Stripe renewals stop at the provider billing period end. No automatic refund was issued.";

  return {
    ok: true,
    closureAt,
    reactivationDays: OWNER_REACTIVATION_DAYS,
    purgeDays: OWNER_PURGE_DAYS,
    reactivateBefore: reactivationDeadline(closureAt).toISOString(),
    scheduledPurgeAt: scheduledPurgeAt(closureAt).toISOString(),
    subscriptionEndsAt: billing.cancelAt ?? null,
    billingNote,
    renterPortalsDisabled: renterUserIds.length,
    closureReason,
    closedEmailSent,
    closedEmailError,
  };
}
