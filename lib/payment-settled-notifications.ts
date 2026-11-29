import "server-only";
import { prisma } from "@/lib/prisma";
import { sendOwnerPaymentReceivedEmail, sendPaymentConfirmationEmail } from "@/lib/email";
import { createInAppNotificationAndPush } from "@/lib/notify-user-mobile";
import { isNotificationChannelEnabled } from "@/lib/notification-preference-check";
import { ownerInvoiceNotificationHref } from "@/lib/notification-hrefs";
import { dispatchOwnerOutboundWebhook } from "@/lib/dispatch-owner-outbound-webhook";
import { resolveFailedPaymentRecoveryForInvoice } from "@/lib/cron/process-failed-payment-recovery";
import { sendOwnerAlertSms, sendTenantSms } from "@/lib/sms";

const DEDUPE_MS = 10 * 60 * 1000;

type PaymentSettledNotifyInput = {
  invoiceId: string;
  tenantId: string;
  amount: number;
  method: string;
  /** Stripe/Square metadata owner id when present. */
  ownerIdHint?: string | null;
  receiptCode?: string | null;
  durableDelivery?: boolean;
};

async function recentlyEmailed(type: string, invoiceId: string, durable = false): Promise<boolean> {
  const since = new Date(Date.now() - DEDUPE_MS);
  const row = await prisma.emailLog.findFirst({
    where: {
      type,
      relatedInvoiceId: invoiceId,
      status: "sent",
      ...(durable ? {} : { createdAt: { gte: since } }),
    },
    select: { id: true },
  });
  return Boolean(row);
}

/** Email + in-app for owner and renter after an invoice is marked paid. Safe to call from webhook, autopay, or sync paths. */
export async function notifyPaymentSettledSideEffects(
  input: PaymentSettledNotifyInput,
): Promise<void> {
  const invoiceId = input.invoiceId.trim();
  const tenantId = input.tenantId.trim();
  if (!invoiceId || !tenantId) return;

  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      userId: true,
      emailNotificationsEnabled: true,
      smsNotificationsEnabled: true,
      smsConsentAt: true,
      phoneVerifiedAt: true,
      location: {
        select: {
          ownerId: true,
          owner: {
            select: {
              id: true,
              createdAt: true,
              trialStartedAt: true,
              userId: true,
              email: true,
              name: true,
              salonName: true,
              selectedPlan: true,
              billingInterval: true,
              stripeSubscriptionId: true,
              stripeSubscriptionStatus: true,
              referralCreditRedeemedMonths: true,
              ownerSubscriptionNextChargeAt: true,
              workspaceStanding: true,
              timeZone: true,
              isGuidedSandbox: true,
              sandboxConvertedAt: true,
              ownerSmsPhone: true,
              ownerSmsAlertsEnabled: true,
              ownerSmsPaymentReceivedEnabled: true,
              ownerSmsBillingEnabled: true,
              ownerSmsConsentAt: true,
            },
          },
        },
      },
      suite: {
        select: {
          location: {
            select: {
              ownerId: true,
              owner: {
                select: {
                  id: true,
                  createdAt: true,
                  trialStartedAt: true,
                  userId: true,
                  email: true,
                  name: true,
                  salonName: true,
                  selectedPlan: true,
                  billingInterval: true,
                  stripeSubscriptionId: true,
                  stripeSubscriptionStatus: true,
                  referralCreditRedeemedMonths: true,
                  ownerSubscriptionNextChargeAt: true,
                  workspaceStanding: true,
                  timeZone: true,
                  isGuidedSandbox: true,
                  sandboxConvertedAt: true,
                  ownerSmsPhone: true,
                  ownerSmsAlertsEnabled: true,
                  ownerSmsPaymentReceivedEnabled: true,
                  ownerSmsBillingEnabled: true,
                  ownerSmsConsentAt: true,
                },
              },
            },
          },
        },
      },
    },
  });
  if (!tenant) return;

  const owner =
    tenant.suite?.location?.owner ??
    tenant.location?.owner ??
    null;
  const ownerId =
    (input.ownerIdHint?.trim() || null) ??
    owner?.id ??
    tenant.suite?.location?.ownerId ??
    tenant.location?.ownerId ??
    null;
  if (!ownerId) return;

  const salonName = owner?.salonName ?? "your salon";
  const tenantName = tenant.name;
  const amount = input.amount;
  const method = input.method;
  const ownerHref = ownerInvoiceNotificationHref(invoiceId);

  const ownerPaymentMessage = `${tenantName} paid $${amount.toFixed(2)} via ${method}.`;

  const failures: string[] = [];
  const ownerEmail = owner?.email?.trim() || null;
  const ownerEmailAllowed =
    !owner?.userId ||
    (await isNotificationChannelEnabled(owner.userId, "payment.received", "email"));
  if (ownerEmail && ownerEmailAllowed && !(await recentlyEmailed("owner_payment_received", invoiceId, input.durableDelivery))) {
    try {
    const result = await sendOwnerPaymentReceivedEmail({
      to: ownerEmail,
      ownerName: owner?.name ?? "there",
      tenantName,
      salonName,
      amount,
      method,
      invoiceId,
      ownerId, reliableDelivery: input.durableDelivery,
    });
    if (input.durableDelivery && !result.ok) failures.push(result.error || "Receipt email failed");
    } catch (error) { if (!input.durableDelivery) throw error; failures.push(error instanceof Error ? error.message : "Receipt email failed"); }
  }

  const tenantEmail = tenant.email?.trim() || null;
  const tenantEmailAllowed =
    tenant.emailNotificationsEnabled !== false &&
    (!tenant.userId ||
      (await isNotificationChannelEnabled(tenant.userId, "payment.confirmation", "email")));
  if (tenantEmail && tenantEmailAllowed && !(await recentlyEmailed("payment_confirmation", invoiceId, input.durableDelivery))) {
    try {
    const result = await sendPaymentConfirmationEmail({
      to: tenantEmail,
      tenantName,
      salonName,
      amount,
      method,
      receiptCode: input.receiptCode ?? null,
      invoiceId,
      ownerId, reliableDelivery: input.durableDelivery,
    });
    if (input.durableDelivery && !result.ok) failures.push(result.error || "Receipt email failed");
    } catch (error) { if (!input.durableDelivery) throw error; failures.push(error instanceof Error ? error.message : "Receipt email failed"); }
  }

  if (failures.length) throw new Error(failures.join("; "));

  if (owner?.userId && (!input.durableDelivery || !await prisma.notification.findFirst({ where: { userId: owner.userId, href: ownerHref, title: "Payment received" }, select: { id: true } }))) {
    await createInAppNotificationAndPush(owner.userId, {
      title: "Payment received",
      body: ownerPaymentMessage,
      href: ownerHref,
      invoiceId,
      tenantId,
      kind: "owner_payment_received",
      eventType: "payment.received",
    });
  }

  if (owner) {
    await sendOwnerAlertSms({
      owner,
      category: "payment",
      type: "sms_owner_payment_received",
      body: `NXRENT: ${tenantName} paid $${amount.toFixed(2)} to ${salonName} via ${method}.`,
      relatedInvoiceId: invoiceId,
    });
  }

  if (owner) {
    await sendTenantSms({
      owner,
      eventType: "payment.confirmation",
      type: "sms_payment_confirmation",
      tenant,
      body: `${salonName}: we received your $${amount.toFixed(2)} payment. Thank you.`,
      relatedInvoiceId: invoiceId,
    });
  }

  void dispatchOwnerOutboundWebhook(ownerId, "invoice.paid", {
    invoiceId,
    tenantId,
    amount,
    method,
  });

  void resolveFailedPaymentRecoveryForInvoice(invoiceId).catch(() => {});
}
