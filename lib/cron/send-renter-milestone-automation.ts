import "server-only";
import { prisma } from "@/lib/prisma";
import { canUseRenewals } from "@/lib/plans";
import { notifyDualDelivery } from "@/lib/notify-dual-delivery";
import { daysUntilUtc, nextAnnualUtcDate, parseBirthDateUtc, utcDayStart } from "@/lib/milestone-dates";
import {
  renderMilestoneAutomationMessage,
  resolveMilestoneAutomationMessages,
} from "@/lib/milestone-automation-messages";
import { resolveTenantWorkspaceOwner } from "@/lib/tenant-workspace-owner";
import { sendRenterMilestoneAutomationEmail } from "@/lib/email";
import { createInAppNotificationAndPush } from "@/lib/notify-user-mobile";

const tenantOwnerSelect = {
  location: {
    select: {
      owner: {
        select: {
          id: true,
          userId: true,
          selectedPlan: true,
          salonName: true,
          name: true,
          closureRequestedAt: true,
          milestoneBirthdayMessage: true,
          milestoneRenterAnniversaryMessage: true,
        },
      },
    },
  },
  suite: {
    select: {
      location: {
        select: {
          owner: {
            select: {
              id: true,
              userId: true,
              selectedPlan: true,
              salonName: true,
              name: true,
              closureRequestedAt: true,
              milestoneBirthdayMessage: true,
              milestoneRenterAnniversaryMessage: true,
            },
          },
        },
      },
    },
  },
} as const;

/** Owner alerts + renter birthday / work-anniversary automation (Growth+, UTC calendar). */
export async function sendRenterMilestoneAutomation(now = new Date()) {
  const today = utcDayStart(now);

  let checked = 0;
  let dayBeforeSent = 0;
  let dayOfSent = 0;
  let renterBirthdaySent = 0;
  let renterAnniversarySent = 0;
  let skipped = 0;
  let failed = 0;

  let cursor: string | undefined;
  for (;;) {
    const tenants = await prisma.tenant.findMany({
      where: {
        status: { not: "INACTIVE" },
        OR: [
          { location: { owner: { userId: { not: null }, closureRequestedAt: null } } },
          { suite: { location: { owner: { userId: { not: null }, closureRequestedAt: null } } } },
        ],
      },
      select: {
        id: true,
        name: true,
        email: true,
        userId: true,
        birthDate: true,
        createdAt: true,
        birthdayOwnerDayBeforeSentYear: true,
        birthdayOwnerDayOfSentYear: true,
        birthdayRenterMessageSentYear: true,
        renterAnniversaryMessageSentYear: true,
        ...tenantOwnerSelect,
      },
      orderBy: { id: "asc" },
      take: 200,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (tenants.length === 0) break;
    cursor = tenants[tenants.length - 1]?.id;
    checked += tenants.length;

  for (const tenant of tenants) {
    const owner = resolveTenantWorkspaceOwner(tenant);
    const ownerUserId = owner?.userId;
    if (!owner || !ownerUserId || owner.closureRequestedAt) {
      skipped += 1;
      continue;
    }
    if (!canUseRenewals(owner.selectedPlan)) {
      skipped += 1;
      continue;
    }

    const firstName = tenant.name.trim().split(/\s+/)[0] || tenant.name.trim() || "Renter";
    const salonName = owner.salonName?.trim() || owner.name?.trim() || "your salon";
    const href = `/tenants?profile=${encodeURIComponent(tenant.id)}`;
    const automation = resolveMilestoneAutomationMessages(owner);

    try {
      if (tenant.birthDate) {
        const parts = parseBirthDateUtc(tenant.birthDate);
        if (parts) {
          const nextBirthday = nextAnnualUtcDate(parts.month, parts.day, today);
          const occasionYear = nextBirthday.getUTCFullYear();
          const days = daysUntilUtc(today, nextBirthday);

          if (days === 1 && tenant.birthdayOwnerDayBeforeSentYear !== occasionYear) {
            await notifyDualDelivery({
              userId: ownerUserId,
              ownerId: owner.id,
              inApp: {
                title: `${firstName}'s birthday is tomorrow`,
                body: "Send a quick note or review their onboarding checklist.",
                href,
                kind: "owner_renter_birthday",
                tenantId: tenant.id,
              },
            });
            await prisma.tenant.update({
              where: { id: tenant.id },
              data: { birthdayOwnerDayBeforeSentYear: occasionYear },
            });
            dayBeforeSent += 1;
          } else if (days === 0 && tenant.birthdayOwnerDayOfSentYear !== occasionYear) {
            await notifyDualDelivery({
              userId: ownerUserId,
              ownerId: owner.id,
              inApp: {
                title: `${firstName}'s birthday is today`,
                body: "Wish them well — their milestone checklist is one tap away.",
                href,
                kind: "owner_renter_birthday",
                tenantId: tenant.id,
              },
            });
            await prisma.tenant.update({
              where: { id: tenant.id },
              data: { birthdayOwnerDayOfSentYear: occasionYear },
            });
            dayOfSent += 1;
          }

          if (days === 0 && tenant.birthdayRenterMessageSentYear !== occasionYear) {
            const body = renderMilestoneAutomationMessage(automation.birthday, {
              firstName,
              renterName: tenant.name.trim(),
              salonName,
            });
            if (tenant.email?.trim()) {
              await sendRenterMilestoneAutomationEmail({
                to: tenant.email.trim(),
                tenantName: tenant.name,
                salonName,
                subject: `Happy birthday from ${salonName}`,
                bodyText: body,
                ownerId: owner.id,
                type: "renter_birthday",
              });
            }
            if (tenant.userId) {
              await createInAppNotificationAndPush(tenant.userId, {
                title: `Happy birthday from ${salonName}`,
                body,
                href: "/portal",
                tenantId: tenant.id,
                kind: "renter_birthday",
              });
            }
            await prisma.tenant.update({
              where: { id: tenant.id },
              data: { birthdayRenterMessageSentYear: occasionYear },
            });
            renterBirthdaySent += 1;
          }
        }
      }

      // Work anniversary is based on Tenant.createdAt (UTC month/day).
      // Skip the signup day itself — years would be 0; only send after a full year.
      const joined = tenant.createdAt;
      const nextAnniv = nextAnnualUtcDate(joined.getUTCMonth(), joined.getUTCDate(), today);
      const annivYear = nextAnniv.getUTCFullYear();
      const annivDays = daysUntilUtc(today, nextAnniv);
      const years = annivYear - joined.getUTCFullYear();

      if (
        annivDays === 0 &&
        years >= 1 &&
        tenant.renterAnniversaryMessageSentYear !== annivYear
      ) {
        const body = renderMilestoneAutomationMessage(automation.renterAnniversary, {
          firstName,
          renterName: tenant.name.trim(),
          salonName,
          years,
        });
        if (tenant.email?.trim()) {
          await sendRenterMilestoneAutomationEmail({
            to: tenant.email.trim(),
            tenantName: tenant.name,
            salonName,
            subject: `${years}-year anniversary with ${salonName}`,
            bodyText: body,
            ownerId: owner.id,
            type: "renter_work_anniversary",
          });
        }
        if (tenant.userId) {
          await createInAppNotificationAndPush(tenant.userId, {
            title: `${years}-year anniversary with ${salonName}`,
            body,
            href: "/portal",
            tenantId: tenant.id,
            kind: "renter_work_anniversary",
          });
        }
        await prisma.tenant.update({
          where: { id: tenant.id },
          data: { renterAnniversaryMessageSentYear: annivYear },
        });
        renterAnniversarySent += 1;
      }
    } catch (error) {
      failed += 1;
      console.error("renter milestone automation failed", tenant.id, error);
    }
  }
  }

  return {
    checked,
    dayBeforeSent,
    dayOfSent,
    renterBirthdaySent,
    renterAnniversarySent,
    skipped,
    failed,
  };
}
