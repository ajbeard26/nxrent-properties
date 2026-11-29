import { prisma } from "@/lib/prisma";
import { sendLeaseRenewalPromptToTenantEmail, sendLeaseExpiredOwnerAlertEmail } from "@/lib/email";
import { tenantInLeaseRenewalWindow } from "@/lib/lease-renewal";
import { DEFAULT_LEASE_EXPIRY_ALERT_DAYS } from "@/lib/lease-alerts";
import { createInAppNotificationAndPush } from "@/lib/notify-user-mobile";
import { canUseRenewals } from "@/lib/plans";

/**
 * Once per tenant per lease cycle: in-app notification, Expo push when registered (+ optional email)
 * when they enter the owner-configured lease expiry window and have not yet chosen renew/decline.
 */
export async function sendLeaseRenewalPrompts(): Promise<{ ok: true; notified: number }> {
  const tenants = await prisma.tenant.findMany({
    where: {
      leaseEndsAt: { not: null, gte: new Date() },
      leaseRenewalIntent: "NONE",
      leaseRenewalPromptedAt: null,
      userId: { not: null },
      status: "ACTIVE",
    },
    select: {
      id: true,
      name: true,
      leaseEndsAt: true,
      userId: true,
      user: { select: { id: true, email: true, name: true } },
      location: {
        select: {
          ownerId: true,
          owner: {
            select: {
              id: true,
              selectedPlan: true,
              leaseExpiryAlertDays: true,
              salonName: true,
              name: true,
              closureRequestedAt: true,
            },
          },
        },
      },
      suite: { select: { name: true } },
    },
  });

  let notified = 0;
  for (const t of tenants) {
    if (t.location.owner.closureRequestedAt) continue;
    if (!canUseRenewals(t.location.owner.selectedPlan)) continue;

    const leaseEnd = t.leaseEndsAt;
    if (!leaseEnd) continue;
    const alertDays = t.location.owner.leaseExpiryAlertDays ?? DEFAULT_LEASE_EXPIRY_ALERT_DAYS;
    if (!tenantInLeaseRenewalWindow({ leaseEndsAt: leaseEnd, alertDays })) continue;

    const stampedAt = new Date();
    const claimed = await prisma.tenant.updateMany({
      where: { id: t.id, leaseRenewalPromptedAt: null, leaseRenewalIntent: "NONE" },
      data: { leaseRenewalPromptedAt: stampedAt },
    });
    if (claimed.count !== 1) continue;

    const to = t.user?.email?.trim();
    const salon =
      t.location.owner.salonName?.trim() || t.location.owner.name?.trim() || "your salon";
    let inAppOk = !t.userId;
    let emailOk = !to;
    if (t.userId) {
      try {
        await createInAppNotificationAndPush(t.userId, {
          title: "Lease ending soon",
          body: `Let your salon know if you plan to renew or move out.`,
          href: "/portal/renewals",
          kind: "tenant_lease_renewal",
          eventType: "lease.expiring",
        });
        inAppOk = true;
      } catch {
        inAppOk = false;
      }
    }
    if (to) {
      try {
        const result = await sendLeaseRenewalPromptToTenantEmail({
          to,
          tenantName: t.name.trim() || "there",
          salonName: salon,
          suiteName: t.suite?.name?.trim() || "your unit",
          leaseEndsAt: leaseEnd,
          ownerId: t.location.owner?.id ?? t.location.ownerId,
        });
        emailOk = result.ok;
      } catch {
        emailOk = false;
      }
    }
    if (!inAppOk && !emailOk) {
      await prisma.tenant.updateMany({
        where: { id: t.id, leaseRenewalPromptedAt: stampedAt, leaseRenewalIntent: "NONE" },
        data: { leaseRenewalPromptedAt: null },
      });
      continue;
    }

    notified += 1;
  }

  return { ok: true, notified };
}

/**
 * Notify owners when a tenant's lease has expired and no renewal decision was made.
 * Runs separately from the tenant prompt -- only fires once per tenant per lease cycle.
 */
export async function notifyOwnersOfExpiredLeases(): Promise<{ ok: true; notified: number }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const expired = await (prisma.tenant as any).findMany({
    where: {
      leaseEndsAt: { not: null, lt: new Date() },
      leaseRenewalIntent: "NONE",
      leaseExpiredOwnerAlertedAt: null,
      status: "ACTIVE",
    },
    select: {
      id: true,
      name: true,
      leaseEndsAt: true,
      location: {
        select: {
          ownerId: true,
          owner: {
            select: {
              id: true,
              selectedPlan: true,
              salonName: true,
              name: true,
              closureRequestedAt: true,
              user: { select: { email: true, name: true } },
            },
          },
        },
      },
    },
  }) as Array<{
    id: string;
    name: string;
    leaseEndsAt: Date | null;
    location: {
      ownerId: string;
      owner: {
        id: string;
        selectedPlan: string | null;
        salonName: string | null;
        name: string | null;
        closureRequestedAt: Date | null;
        user: { email: string | null; name: string | null } | null;
      };
    };
  }>;

  let notified = 0;
  for (const t of expired) {
    const leaseEnd = t.leaseEndsAt;
    if (!leaseEnd) continue;
    const owner = t.location.owner;
    if (owner.closureRequestedAt) continue;
    if (!canUseRenewals(owner.selectedPlan)) continue;
    const ownerEmail = owner.user?.email?.trim();
    if (!ownerEmail) continue;

    const stampedAt = new Date();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const claimed = await (prisma.tenant as any).updateMany({
      where: { id: t.id, leaseExpiredOwnerAlertedAt: null, leaseRenewalIntent: "NONE" },
      data: { leaseExpiredOwnerAlertedAt: stampedAt },
    });
    if (claimed.count !== 1) continue;

    let delivered = false;
    try {
      const result = await sendLeaseExpiredOwnerAlertEmail({
        to: ownerEmail,
        ownerName: owner.user?.name?.trim() || owner.name?.trim() || "there",
        salonName: owner.salonName?.trim() || owner.name?.trim() || "your salon",
        tenantName: t.name,
        tenantId: t.id,
        leaseEndsAt: leaseEnd.toLocaleDateString(),
        ownerId: owner.id,
      });
      delivered = result.ok;
    } catch {
      delivered = false;
    }
    if (!delivered) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (prisma.tenant as any).updateMany({
        where: { id: t.id, leaseExpiredOwnerAlertedAt: stampedAt, leaseRenewalIntent: "NONE" },
        data: { leaseExpiredOwnerAlertedAt: null },
      });
      continue;
    }

    notified += 1;
  }

  return { ok: true, notified };
}
