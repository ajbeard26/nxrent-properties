import { prisma } from "@/lib/prisma";
import { canUseLateFees } from "@/lib/plans";
import { calendarDaysAfterDueInZone } from "@/lib/zoned-time";
import { earliestDueDunningStage, type DunningStageName } from "@/lib/dunning-stage";
import {
  sendDunningPreDueReminderEmail,
  sendDunningOverdueReminderEmail,
} from "@/lib/email";
import { appHref } from "@/lib/site-urls";
import { isNotificationChannelEnabled } from "@/lib/notification-preference-check";
import { createInAppNotificationAndPush } from "@/lib/notify-user-mobile";
import { invoiceHasSettlingAchPayment } from "@/lib/invoice-settling-payment";
import { isOwnerWorkspaceClosed } from "@/lib/owner-account-closure";
import { sendTenantSms } from "@/lib/sms";
import { applyEmailMergeTags } from "@/lib/email-merge-tags";
import { lateFeeClockStart } from "@/lib/late-fee-timing";
import { parseLateFeeParentInvoiceId } from "@/lib/late-fee-invoice";

type DunningResult = {
  ownerId: string;
  sent: number;
  skipped: number;
  errors: string[];
};

type TemplateConfig = {
  dunningPreDueSubject: string | null;
  dunningPreDueBody: string | null;
  dunningStage1Subject: string | null;
  dunningStage1Body: string | null;
  dunningStage2Subject: string | null;
  dunningStage2Body: string | null;
  dunningStage3Subject: string | null;
  dunningStage3Body: string | null;
};

const DUNNING_STAGE_TYPE: Record<DunningStageName, string> = {
  pre_due: "dunning_pre_due",
  stage1: "dunning_overdue_stage1",
  stage2: "dunning_overdue_stage2",
  stage3: "dunning_overdue_stage3",
};

/**
 * Process dunning email sequences for all owners who have dunning enabled.
 *
 * Logic per owner:
 *  - Pre-due: PENDING invoices inside the configured days-before window
 *  - Stages 1–3: overdue invoices on or after each offset; a missed day still sends once
 *
 * One stage per invoice per run. EmailLog / SmsLog for that stage blocks a repeat.
 */
export async function processDunningSequences(): Promise<DunningResult[]> {
  const policies = await prisma.lateFeePolicy.findMany({
    where: { dunningEnabled: true },
    include: {
      owner: {
        select: {
          id: true,
          createdAt: true,
          trialStartedAt: true,
          selectedPlan: true,
          salonName: true,
          name: true,
          billingInterval: true,
          stripeSubscriptionId: true,
          stripeSubscriptionStatus: true,
          referralCreditRedeemedMonths: true,
          ownerSubscriptionNextChargeAt: true,
          workspaceStanding: true,
          closureRequestedAt: true,
          timeZone: true,
          isGuidedSandbox: true,
          sandboxConvertedAt: true,
          emailTemplateConfig: {
            select: {
              dunningPreDueSubject: true,
              dunningPreDueBody: true,
              dunningStage1Subject: true,
              dunningStage1Body: true,
              dunningStage2Subject: true,
              dunningStage2Body: true,
              dunningStage3Subject: true,
              dunningStage3Body: true,
            },
          },
        },
      },
    },
  });

  const results: DunningResult[] = [];
  const now = new Date();

  for (const policy of policies) {
    const result: DunningResult = {
      ownerId: policy.ownerId,
      sent: 0,
      skipped: 0,
      errors: [],
    };

    if (isOwnerWorkspaceClosed(policy.owner.closureRequestedAt)) {
      result.skipped++;
      results.push(result);
      continue;
    }

    if (!canUseLateFees(policy.owner.selectedPlan)) {
      result.skipped++;
      results.push(result);
      continue;
    }

    try {
      const salonName = policy.owner.salonName?.trim() || policy.owner.name?.trim() || "Your salon";
      const tplCfg: TemplateConfig = policy.owner.emailTemplateConfig ?? {
        dunningPreDueSubject: null,
        dunningPreDueBody: null,
        dunningStage1Subject: null,
        dunningStage1Body: null,
        dunningStage2Subject: null,
        dunningStage2Body: null,
        dunningStage3Subject: null,
        dunningStage3Body: null,
      };

      const invoices = await prisma.invoice.findMany({
        where: {
          tenant: { location: { ownerId: policy.ownerId } },
          status: { in: ["PENDING", "OVERDUE"] },
          dueDate: { not: null },
        },
        select: {
          id: true,
          amount: true,
          dueDate: true,
          createdAt: true,
          note: true,
          status: true,
          tenantId: true,
          payments: {
            select: {
              amount: true,
              method: true,
              recordStatus: true,
              stripePaymentIntentId: true,
              stripeStatus: true,
            },
          },
          tenant: {
            select: {
              name: true,
              email: true,
              phone: true,
              userId: true,
              emailNotificationsEnabled: true,
              smsNotificationsEnabled: true,
              smsConsentAt: true,
              phoneVerifiedAt: true,
            },
          },
        },
      });

      for (const invoice of invoices) {
        if (!invoice.dueDate) {
          result.skipped++;
          continue;
        }

        if (!invoice.tenant.email?.trim() && !invoice.tenant.smsNotificationsEnabled) {
          result.skipped++;
          continue;
        }

        if (invoiceHasSettlingAchPayment(invoice.payments)) {
          result.skipped++;
          continue;
        }

        if (parseLateFeeParentInvoiceId(invoice.note)) {
          result.skipped++;
          continue;
        }

        const dueDate = lateFeeClockStart(invoice.dueDate, invoice.createdAt);
        const daysPastDue = calendarDaysAfterDueInZone(dueDate, now, policy.owner.timeZone);
        const daysUntilDue = -daysPastDue;

        const portalLink = appHref(`/portal/payments/history?invoice=${encodeURIComponent(invoice.id)}`);

        const mergeTags: Record<string, string> = {
          tenantName: invoice.tenant.name,
          salonName,
          amount: `$${invoice.amount.toFixed(2)}`,
          dueDate: dueDate.toLocaleDateString(),
          daysPastDue: String(daysPastDue),
          daysUntilDue: String(daysUntilDue),
          portalLink,
        };

        const stageTypes = Object.values(DUNNING_STAGE_TYPE);
        const [sentEmails, sentSms] = await Promise.all([
          prisma.emailLog.findMany({
            where: {
              ownerId: policy.ownerId,
              relatedInvoiceId: invoice.id,
              type: { in: stageTypes },
              status: "sent",
            },
            select: { type: true },
          }),
          prisma.smsLog.findMany({
            where: {
              ownerId: policy.ownerId,
              relatedInvoiceId: invoice.id,
              type: { in: stageTypes.map((type) => `sms_${type}`) },
              status: { in: ["sent", "queued", "deferred", "skipped"] },
            },
            select: { type: true },
          }),
        ]);
        const emailDone = new Set(sentEmails.map((row) => row.type));
        const smsDone = new Set(sentSms.map((row) => row.type));
        const completed = (Object.entries(DUNNING_STAGE_TYPE) as Array<[DunningStageName, string]>)
          .filter(([_, type]) => {
            const emailOk = !invoice.tenant.email?.trim() || emailDone.has(type);
            const smsOk = !invoice.tenant.smsNotificationsEnabled || smsDone.has(`sms_${type}`);
            return emailOk && smsOk;
          })
          .map(([name]) => name);
        const selected = earliestDueDunningStage({
          status: invoice.status,
          daysUntilDue,
          daysPastDue,
          beforeDue: policy.dunningDaysBeforeDue,
          afterDue: [
            policy.dunningDaysAfterDue1,
            policy.dunningDaysAfterDue2,
            policy.dunningDaysAfterDue3,
          ],
          completed,
        });
        if (!selected) {
          result.skipped++;
          continue;
        }

        const stagesAttempted: {
          type: string;
          prefKey: "invoice.due_reminder" | "invoice.overdue_notice";
          inAppTitle: string;
          inAppBody: string;
          smsBody: string;
          fn: (() => Promise<unknown>) | null;
        }[] = [];

        if (selected === "pre_due" && policy.dunningDaysBeforeDue != null) {
          const customSubject = tplCfg.dunningPreDueSubject
            ? applyEmailMergeTags(tplCfg.dunningPreDueSubject, mergeTags)
            : undefined;
          const customBody = tplCfg.dunningPreDueBody
            ? applyEmailMergeTags(tplCfg.dunningPreDueBody, mergeTags)
            : undefined;

          stagesAttempted.push({
            type: "dunning_pre_due",
            prefKey: "invoice.due_reminder",
            inAppTitle: "Payment due soon",
            inAppBody: `$${invoice.amount.toFixed(2)} is due on ${dueDate.toLocaleDateString()}.`,
            smsBody: `${salonName}: rent of $${invoice.amount.toFixed(2)} is due ${dueDate.toLocaleDateString()}. Pay in your renter portal.`,
            fn: invoice.tenant.email?.trim()
              ? () =>
                  sendDunningPreDueReminderEmail({
                    to: invoice.tenant.email!,
                    tenantName: invoice.tenant.name,
                    salonName,
                    amount: invoice.amount,
                    dueDate: dueDate.toISOString(),
                    invoiceId: invoice.id,
                    daysUntilDue: policy.dunningDaysBeforeDue!,
                    subjectOverride: customSubject,
                    bodyOverride: customBody,
                    ownerId: policy.ownerId,
                  })
              : null,
          });
        }

        if (selected === "stage1" && policy.dunningDaysAfterDue1 != null) {
          const customSubject = tplCfg.dunningStage1Subject
            ? applyEmailMergeTags(tplCfg.dunningStage1Subject, mergeTags)
            : undefined;
          const customBody = tplCfg.dunningStage1Body
            ? applyEmailMergeTags(tplCfg.dunningStage1Body, mergeTags)
            : undefined;

          stagesAttempted.push({
            type: "dunning_overdue_stage1",
            prefKey: "invoice.overdue_notice",
            inAppTitle: "Invoice overdue",
            inAppBody: `$${invoice.amount.toFixed(2)} is ${policy.dunningDaysAfterDue1} day${policy.dunningDaysAfterDue1 === 1 ? "" : "s"} past due.`,
            smsBody: `${salonName}: rent of $${invoice.amount.toFixed(2)} is past due. Pay in your renter portal.`,
            fn: invoice.tenant.email?.trim()
              ? () =>
                  sendDunningOverdueReminderEmail({
                to: invoice.tenant.email!,
                tenantName: invoice.tenant.name,
                salonName,
                amount: invoice.amount,
                dueDate: dueDate.toISOString(),
                invoiceId: invoice.id,
                daysPastDue: policy.dunningDaysAfterDue1!,
                stage: 1,
                subjectOverride: customSubject,
                bodyOverride: customBody,
                ownerId: policy.ownerId,
              })
              : null,
          });
        }

        if (selected === "stage2" && policy.dunningDaysAfterDue2 != null) {
          const customSubject = tplCfg.dunningStage2Subject
            ? applyEmailMergeTags(tplCfg.dunningStage2Subject, mergeTags)
            : undefined;
          const customBody = tplCfg.dunningStage2Body
            ? applyEmailMergeTags(tplCfg.dunningStage2Body, mergeTags)
            : undefined;

          stagesAttempted.push({
            type: "dunning_overdue_stage2",
            prefKey: "invoice.overdue_notice",
            inAppTitle: "Overdue invoice — 2nd notice",
            inAppBody: `$${invoice.amount.toFixed(2)} remains unpaid (${policy.dunningDaysAfterDue2} days overdue).`,
            smsBody: `${salonName}: rent of $${invoice.amount.toFixed(2)} is past due. Pay in your renter portal.`,
            fn: invoice.tenant.email?.trim()
              ? () =>
                  sendDunningOverdueReminderEmail({
                to: invoice.tenant.email!,
                tenantName: invoice.tenant.name,
                salonName,
                amount: invoice.amount,
                dueDate: dueDate.toISOString(),
                invoiceId: invoice.id,
                daysPastDue: policy.dunningDaysAfterDue2!,
                stage: 2,
                subjectOverride: customSubject,
                bodyOverride: customBody,
                ownerId: policy.ownerId,
              })
              : null,
          });
        }

        if (selected === "stage3" && policy.dunningDaysAfterDue3 != null) {
          const customSubject = tplCfg.dunningStage3Subject
            ? applyEmailMergeTags(tplCfg.dunningStage3Subject, mergeTags)
            : undefined;
          const customBody = tplCfg.dunningStage3Body
            ? applyEmailMergeTags(tplCfg.dunningStage3Body, mergeTags)
            : undefined;

          stagesAttempted.push({
            type: "dunning_overdue_stage3",
            prefKey: "invoice.overdue_notice",
            inAppTitle: "Final overdue notice",
            inAppBody: `$${invoice.amount.toFixed(2)} requires immediate attention (${policy.dunningDaysAfterDue3} days overdue).`,
            smsBody: `${salonName}: rent of $${invoice.amount.toFixed(2)} is past due. Pay in your renter portal.`,
            fn: invoice.tenant.email?.trim()
              ? () =>
                  sendDunningOverdueReminderEmail({
                to: invoice.tenant.email!,
                tenantName: invoice.tenant.name,
                salonName,
                amount: invoice.amount,
                dueDate: dueDate.toISOString(),
                invoiceId: invoice.id,
                daysPastDue: policy.dunningDaysAfterDue3!,
                stage: 3,
                subjectOverride: customSubject,
                bodyOverride: customBody,
                ownerId: policy.ownerId,
              })
              : null,
          });
        }

        for (const stage of stagesAttempted) {
          const recentEmail = emailDone.has(stage.type);
          const recentSms = smsDone.has(`sms_${stage.type}`);

          const emailPrefOn =
            !invoice.tenant.userId ||
            (await isNotificationChannelEnabled(invoice.tenant.userId, stage.prefKey, "email"));
          const emailAllowed =
            Boolean(stage.fn) &&
            invoice.tenant.emailNotificationsEnabled !== false &&
            emailPrefOn;

          try {
            let emailSmsDelivered = false;
            if (emailAllowed && !recentEmail && stage.fn) {
              await stage.fn();
              emailSmsDelivered = true;
            }

            if (!recentSms && invoice.tenant.smsNotificationsEnabled) {
              const sms = await sendTenantSms({
                owner: policy.owner,
                eventType: stage.prefKey,
                type: `sms_${stage.type}`,
                tenant: invoice.tenant,
                body: stage.smsBody,
                relatedInvoiceId: invoice.id,
                respectQuietHours: true,
              });
              if (sms.ok) emailSmsDelivered = true;
              else if (sms.skipped && sms.skipped !== "quiet_hours") {
                await prisma.smsLog.create({
                  data: {
                    ownerId: policy.ownerId,
                    to: invoice.tenant.phone?.trim() || "skipped",
                    type: `sms_${stage.type}`,
                    status: "skipped",
                    relatedInvoiceId: invoice.id,
                    error: sms.skipped.slice(0, 200),
                  },
                }).catch(() => {});
              }
            }

            let pushDelivered = false;
            if (invoice.tenant.userId && !recentEmail && !recentSms) {
              await createInAppNotificationAndPush(invoice.tenant.userId, {
                title: stage.inAppTitle,
                body: stage.inAppBody,
                href: `/portal/payments?invoice=${encodeURIComponent(invoice.id)}&pay=1`,
                invoiceId: invoice.id,
                tenantId: invoice.tenantId,
                kind: stage.type,
                eventType: stage.prefKey,
              });
              pushDelivered = true;
            }

            if (emailSmsDelivered || pushDelivered) {
              result.sent++;
            } else {
              result.skipped++;
            }
          } catch (err) {
            result.errors.push(
              `invoice ${invoice.id} (${stage.type}): ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        }
      }
    } catch (err) {
      result.errors.push(
        `owner ${policy.ownerId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    results.push(result);
  }

  return results;
}
