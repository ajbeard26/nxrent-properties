import { prisma } from "@/lib/prisma";
import { canUseLateFees } from "@/lib/plans";
import { calendarDaysAfterDue, lateFeeClockStart } from "@/lib/late-fee-timing";
import {
  sendDunningOverdueReminderEmail,
  sendDunningPreDueReminderEmail,
} from "@/lib/email";
import { appHref } from "@/lib/site-urls";
import { isNotificationChannelEnabled } from "@/lib/notification-preference-check";
import { createInAppNotificationAndPush } from "@/lib/notify-user-mobile";
import { invoiceHasSettlingAchPayment } from "@/lib/invoice-settling-payment";
import { ownerInvoiceWhere, type OwnerAccessContext } from "@/lib/owner-permissions";
import { sendTenantSms, tenantSmsConsentOk } from "@/lib/sms";
import { applyEmailMergeTags } from "@/lib/email-merge-tags";

function startOfDay(d: Date): Date {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  return out;
}

function calendarDaysUntilDue(dueDate: Date, now: Date): number {
  return -calendarDaysAfterDue(dueDate, now);
}

function isInvoicePastDue(status: string, dueDate: Date, now: Date): boolean {
  if (status === "OVERDUE") return true;
  if (status === "PENDING") return calendarDaysAfterDue(dueDate, now) > 0;
  return false;
}

type DunningStage = "pre_due" | "overdue_1" | "overdue_2" | "overdue_3";

function pickStage(
  status: string,
  dueDate: Date,
  today: Date,
  policy: {
    dunningDaysBeforeDue: number | null;
    dunningDaysAfterDue1: number | null;
    dunningDaysAfterDue2: number | null;
    dunningDaysAfterDue3: number | null;
  },
): DunningStage | null {
  const daysUntilDue = calendarDaysUntilDue(dueDate, today);
  const daysPastDue = calendarDaysAfterDue(dueDate, today);

  if (
    policy.dunningDaysBeforeDue != null &&
    status === "PENDING" &&
    daysUntilDue >= 0 &&
    (daysUntilDue <= policy.dunningDaysBeforeDue || daysPastDue === 0)
  ) {
    return "pre_due";
  }

  if (!isInvoicePastDue(status, dueDate, today)) return null;

  if (policy.dunningDaysAfterDue3 != null && daysPastDue >= policy.dunningDaysAfterDue3) {
    return "overdue_3";
  }
  if (policy.dunningDaysAfterDue2 != null && daysPastDue >= policy.dunningDaysAfterDue2) {
    return "overdue_2";
  }
  if (policy.dunningDaysAfterDue1 != null && daysPastDue >= policy.dunningDaysAfterDue1) {
    return "overdue_1";
  }
  return "overdue_1";
}

type SendInvoiceDunningResult =
  | { ok: true; stage: string; emailed: boolean }
  | { ok: false; error: string; code?: "not_found" | "not_eligible" | "cooldown" | "no_email" };

/**
 * Owner-initiated dunning email for a single invoice (uses configured templates).
 * Skips the 48h cron dedupe window so owners can nudge on demand.
 */
export async function sendManualInvoiceDunning(opts: {
  ownerId: string;
  invoiceId: string;
  /** When provided, respects assigned-manager location scope. */
  accessCtx?: OwnerAccessContext;
}): Promise<SendInvoiceDunningResult> {
  const policy = await prisma.lateFeePolicy.findUnique({
    where: { ownerId: opts.ownerId },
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
          timeZone: true,
          isGuidedSandbox: true,
          sandboxConvertedAt: true,
          emailTemplateConfig: true,
        },
      },
    },
  });

  if (!policy?.dunningEnabled) {
    return { ok: false, error: "Turn on dunning under Settings → Automations first.", code: "not_eligible" };
  }

  if (!canUseLateFees(policy.owner.selectedPlan)) {
    return { ok: false, error: "Dunning requires Growth or Scale.", code: "not_eligible" };
  }

  const invoice = await prisma.invoice.findFirst({
    where: {
      id: opts.invoiceId,
      ...(opts.accessCtx ? ownerInvoiceWhere(opts.accessCtx) : { tenant: { location: { ownerId: opts.ownerId } } }),
      status: { in: ["PENDING", "OVERDUE"] },
    },
    select: {
      id: true,
      amount: true,
      dueDate: true,
      createdAt: true,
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

  if (!invoice?.dueDate) {
    return { ok: false, error: "Invoice not found or has no due date.", code: "not_found" };
  }

  if (invoiceHasSettlingAchPayment(invoice.payments)) {
    return { ok: false, error: "ACH payment is still settling for this invoice.", code: "not_eligible" };
  }

  const today = startOfDay(new Date());
  const clockStart = lateFeeClockStart(invoice.dueDate, invoice.createdAt);
  const stage = pickStage(invoice.status, clockStart, today, policy);
  if (!stage) {
    return { ok: false, error: "This invoice is not eligible for a dunning email right now.", code: "not_eligible" };
  }

  const salonName = policy.owner.salonName?.trim() || policy.owner.name?.trim() || "Your salon";
  const tplCfg = policy.owner.emailTemplateConfig;
  const dueDate = clockStart;
  const daysUntilDue = calendarDaysUntilDue(dueDate, today);
  const daysPastDue = calendarDaysAfterDue(dueDate, today);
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

  let emailType: string;
  let prefKey: "invoice.due_reminder" | "invoice.overdue_notice";
  let inAppTitle: string;
  let inAppBody: string;
  let sendFn: (() => Promise<unknown>) | null = null;

  if (stage === "pre_due") {
    emailType = "dunning_pre_due";
    prefKey = "invoice.due_reminder";
    inAppTitle = "Payment due soon";
    inAppBody = `$${invoice.amount.toFixed(2)} is due on ${dueDate.toLocaleDateString()}.`;
    sendFn = invoice.tenant.email?.trim()
      ? () =>
          sendDunningPreDueReminderEmail({
            to: invoice.tenant.email!,
            tenantName: invoice.tenant.name,
            salonName,
            amount: invoice.amount,
            dueDate: dueDate.toISOString(),
            invoiceId: invoice.id,
            daysUntilDue: Math.max(0, daysUntilDue),
            subjectOverride: tplCfg?.dunningPreDueSubject
              ? applyEmailMergeTags(tplCfg.dunningPreDueSubject, mergeTags)
              : undefined,
            bodyOverride: tplCfg?.dunningPreDueBody
              ? applyEmailMergeTags(tplCfg.dunningPreDueBody, mergeTags)
              : undefined,
            ownerId: opts.ownerId,
          })
      : null;
  } else {
    const stageNum = stage === "overdue_3" ? 3 : stage === "overdue_2" ? 2 : 1;
    const daysForStage =
      stageNum === 3
        ? policy.dunningDaysAfterDue3!
        : stageNum === 2
          ? policy.dunningDaysAfterDue2!
          : policy.dunningDaysAfterDue1!;
    emailType = `dunning_overdue_stage${stageNum}`;
    prefKey = "invoice.overdue_notice";
    inAppTitle = stageNum === 3 ? "Final overdue notice" : "Invoice overdue";
    inAppBody = `$${invoice.amount.toFixed(2)} is ${daysPastDue} day${daysPastDue === 1 ? "" : "s"} past due.`;
    const subjectKey = `dunningStage${stageNum}Subject` as const;
    const bodyKey = `dunningStage${stageNum}Body` as const;
    sendFn = invoice.tenant.email?.trim()
      ? () =>
          sendDunningOverdueReminderEmail({
            to: invoice.tenant.email!,
            tenantName: invoice.tenant.name,
            salonName,
            amount: invoice.amount,
            dueDate: dueDate.toISOString(),
            invoiceId: invoice.id,
            daysPastDue: Math.max(daysPastDue, daysForStage),
            stage: stageNum,
            subjectOverride: tplCfg?.[subjectKey]
              ? applyEmailMergeTags(String(tplCfg[subjectKey]), mergeTags)
              : undefined,
            bodyOverride: tplCfg?.[bodyKey]
              ? applyEmailMergeTags(String(tplCfg[bodyKey]), mergeTags)
              : undefined,
            ownerId: opts.ownerId,
          })
      : null;
  }

  const emailPrefOn =
    !invoice.tenant.userId ||
    (await isNotificationChannelEnabled(invoice.tenant.userId, prefKey, "email"));
  const emailAllowed =
    Boolean(sendFn) &&
    invoice.tenant.emailNotificationsEnabled !== false &&
    emailPrefOn;

  const smsBody =
    prefKey === "invoice.due_reminder"
      ? `${salonName}: rent of $${invoice.amount.toFixed(2)} is due ${dueDate.toLocaleDateString()}. Pay in your renter portal.`
      : `${salonName}: rent of $${invoice.amount.toFixed(2)} is past due. Pay in your renter portal.`;

  let emailed = false;
  if (emailAllowed && sendFn) {
    await sendFn();
    emailed = true;
  }

  const smsResult = await sendTenantSms({
    owner: policy.owner,
    eventType: prefKey,
    type: `sms_${emailType}`,
    tenant: invoice.tenant,
    body: smsBody,
    relatedInvoiceId: invoice.id,
  });

  if (!emailed && !smsResult.ok) {
    if (!invoice.tenant.email?.trim() && !tenantSmsConsentOk(invoice.tenant)) {
      return { ok: false, error: "Add an email or SMS-opted mobile number on this renter first.", code: "no_email" };
    }
    if (!emailAllowed) {
      return { ok: false, error: "Renter has email notifications turned off for this type.", code: "not_eligible" };
    }
    return { ok: false, error: "Could not send this reminder.", code: "not_eligible" };
  }

  if (invoice.tenant.userId) {
    await createInAppNotificationAndPush(invoice.tenant.userId, {
      title: inAppTitle,
      body: inAppBody,
      href: `/portal/payments?invoice=${encodeURIComponent(invoice.id)}&pay=1`,
      invoiceId: invoice.id,
      tenantId: invoice.tenantId,
      kind: emailType,
      eventType: prefKey,
    });
  }

  return { ok: true, stage: emailType, emailed: emailed || false };
}
