import type { Prisma } from "@/generated/prisma/client";
import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { sendPaymentFailedEmail } from "@/lib/email";
import { notifyPaymentSettledSideEffects } from "@/lib/payment-settled-notifications";
import { paymentAmountMatchesProcessorCents } from "@/lib/payment-settlement-validation";
import { notifyDualDelivery } from "@/lib/notify-dual-delivery";
import { ownerInvoiceNotificationHref } from "@/lib/notification-hrefs";
import { tenantWorkspaceAllowsAutopay } from "@/lib/tenant-workspace-plan";
import { createReceiptCode } from "@/lib/referral-constants";
import { scheduleFailedPaymentRecovery } from "@/lib/cron/process-failed-payment-recovery";

function stripeResourceId(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  if (typeof value === "object" && typeof value.id === "string") return value.id;
  return null;
}

async function persistStripePaymentMethodFromIntent(
  stripe: Stripe,
  intent: Stripe.PaymentIntent,
  tenantId: string,
  opts: { saveMethodOnFile: boolean; enrollAutopay: boolean },
): Promise<void> {
  if (!opts.saveMethodOnFile && !opts.enrollAutopay) return;

  const full = await stripe.paymentIntents.retrieve(intent.id, {
    expand: ["latest_charge", "payment_method"],
  });
  const chargeRaw = full.latest_charge;
  const charge =
    chargeRaw && typeof chargeRaw === "object" && "payment_method_details" in chargeRaw
      ? (chargeRaw as Stripe.Charge)
      : null;
  const details = charge?.payment_method_details;
  const pm =
    full.payment_method && typeof full.payment_method === "object"
      ? (full.payment_method as Stripe.PaymentMethod)
      : null;
  const methodType = pm?.type || full.payment_method_types?.[0] || "";
  let last4: string | null = null;
  let method: "CARD" | "ACH" | null = null;

  if (methodType === "card") {
    method = "CARD";
    last4 = details?.card?.last4 ?? pm?.card?.last4 ?? null;
  } else if (methodType === "us_bank_account") {
    method = "ACH";
    last4 = details?.us_bank_account?.last4 ?? pm?.us_bank_account?.last4 ?? null;
  }

  const savedStripeCustomerId = stripeResourceId(full.customer) ?? stripeResourceId(pm?.customer);
  const savedStripePaymentMethodId = stripeResourceId(full.payment_method) ?? stripeResourceId(pm);
  if (!method || !savedStripeCustomerId || !savedStripePaymentMethodId) return;

  const enrollAutopay = opts.enrollAutopay && (await tenantWorkspaceAllowsAutopay(prisma, tenantId));

  await prisma.tenant.update({
    where: { id: tenantId },
    data: {
      paymentProvider: "STRIPE",
      paymentMethod: method,
      paymentLast4: last4,
      stripeCustomerId: savedStripeCustomerId,
      stripePaymentMethodId: savedStripePaymentMethodId,
      ...(enrollAutopay ? { autoPayEnabled: true } : {}),
    },
  });
}

/** Settle renter invoice PaymentIntents (portal checkout, autopay, owner-direct Stripe). */
export async function handleStripeTenantPaymentIntent(
  stripe: Stripe,
  intent: Stripe.PaymentIntent,
): Promise<void> {
  const invoiceId = String(intent.metadata?.invoiceId || "");
  const tenantId = String(intent.metadata?.tenantId || "");
  const ownerId = String(intent.metadata?.ownerId || "");
  const saveMethodOnFile = String(intent.metadata?.saveMethodOnFile || "") === "1";

  if (!invoiceId || !tenantId) return;

  const enrollAutopay =
    String(intent.metadata?.enrollAutopay || "") === "1" && (await tenantWorkspaceAllowsAutopay(prisma, tenantId));

  const status = intent.status;

  let payment = await prisma.payment.findFirst({
    where: { stripePaymentIntentId: intent.id },
    select: { id: true, amount: true, tenantId: true, invoiceId: true },
  });

  if (!payment && status === "succeeded") {
    const methodType = intent.payment_method_types?.[0] || "";
    payment = await prisma.payment.create({
      data: {
        tenantId,
        invoiceId,
        amount: intent.amount / 100,
        method: methodType === "us_bank_account" ? "ACH" : "CARD",
        recordStatus: "CONFIRMED",
        receiptCode: createReceiptCode(),
        stripePaymentIntentId: intent.id,
        stripeStatus: status,
        settledAt: new Date(),
        note: "Stripe payment settled (reconciled)",
      },
      select: { id: true, amount: true, tenantId: true, invoiceId: true },
    });
  }

  if (payment) {
    await prisma.payment.update({
      where: { id: payment.id },
      data: {
        stripeStatus: status,
        recordStatus:
          status === "succeeded" ? "CONFIRMED" : status === "canceled" ? "FAILED" : "PENDING",
        settledAt: status === "succeeded" ? new Date() : undefined,
        note:
          status === "succeeded"
            ? "Stripe payment settled"
            : status === "processing"
              ? "Stripe payment processing"
              : status === "canceled"
                ? "Stripe payment canceled"
                : "Stripe payment failed",
      },
    });
    if (status === "canceled" || status === "requires_payment_method") {
      await scheduleFailedPaymentRecovery(payment.id);
    }
  }

  if (status === "requires_payment_method" || status === "canceled") {
    const failedTenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        name: true,
        email: true,
        location: { select: { owner: { select: { id: true, salonName: true, user: { select: { id: true, email: true } } } } } },
        suite: {
          select: {
            location: {
              select: {
                owner: {
                  select: {
                    id: true,
                    salonName: true,
                    user: { select: { id: true, email: true, name: true } },
                  },
                },
              },
            },
          },
        },
      },
    });
    const ownerRec = failedTenant?.suite?.location?.owner ?? failedTenant?.location?.owner;
    if (failedTenant?.email) {
      void sendPaymentFailedEmail({
        to: failedTenant.email,
        tenantName: failedTenant.name,
        salonName: ownerRec?.salonName ?? "your salon",
        amount: intent.amount / 100,
        invoiceId,
        ownerId: ownerId.trim() || null,
      }).catch(() => {});
    }
    if (ownerRec?.user?.id) {
      void notifyDualDelivery({
        userId: ownerRec.user.id,
        ownerId: ownerRec.id,
        inApp: {
          title: `Payment failed -- ${failedTenant?.name ?? "Renter"}`,
          body: `A payment of $${(intent.amount / 100).toFixed(2)} failed. Follow up with them directly.`,
          href: ownerInvoiceNotificationHref(invoiceId),
          invoiceId,
          kind: "owner_payment_failed",
          eventType: "autopay.failed",
        },
        mail: {
          subject: `Payment failed -- ${failedTenant?.name ?? "renter"}`,
          type: "autopay_failure_owner",
          body: `A payment of <strong>$${(intent.amount / 100).toFixed(2)}</strong> from <strong>${failedTenant?.name ?? "a renter"}</strong> failed. Please follow up with them directly to collect payment.`,
          ctaLabel: "View invoice",
          ctaHref: ownerInvoiceNotificationHref(invoiceId),
        },
      });
    }
  }

  if (status === "processing" && saveMethodOnFile) {
    await persistStripePaymentMethodFromIntent(stripe, intent, tenantId, {
      saveMethodOnFile,
      enrollAutopay,
    });
  }

  if (status !== "succeeded") return;

  const { paidNow } = await prisma.$transaction(async (tx): Promise<{ paidNow: boolean }> => {
    const inv = await tx.invoice.findFirst({
      where: { id: invoiceId, tenantId },
      select: {
        id: true,
        status: true,
        tenantId: true,
        tenant: {
          select: {
            location: { select: { ownerId: true } },
            suite: { select: { location: { select: { ownerId: true } } } },
          },
        },
      },
    });
    if (!inv || inv.status === "PAID") {
      return { paidNow: false };
    }

    const invOwnerId = inv.tenant?.suite?.location?.ownerId ?? inv.tenant?.location?.ownerId ?? null;
    if (ownerId && invOwnerId && ownerId !== invOwnerId) {
      console.error(
        `[stripe-webhook] owner mismatch invoice=${invoiceId} meta=${ownerId} actual=${invOwnerId}`,
      );
      return { paidNow: false };
    }

    if (!payment) {
      console.error(`[stripe-webhook] missing payment row for intent=${intent.id}`);
      return { paidNow: false };
    }
    if (payment.tenantId !== tenantId || (payment.invoiceId && payment.invoiceId !== invoiceId)) {
      console.error(`[stripe-webhook] payment row tenant/invoice mismatch intent=${intent.id}`);
      return { paidNow: false };
    }
    const amountOk = paymentAmountMatchesProcessorCents(payment.amount, intent.amount);
    if (!amountOk) {
      console.warn(
        `[stripe-webhook] amount mismatch intent=${intent.id} stored=${payment.amount} stripe=${intent.amount} — trusting Stripe settlement`,
      );
      await tx.payment.update({
        where: { id: payment.id },
        data: { amount: intent.amount / 100 },
      });
    }

    await tx.invoice.update({
      where: { id: invoiceId },
      data: { status: "PAID", paidAt: new Date() },
    });

    const remainingOpen = await tx.invoice.count({
      where: { tenantId, status: { in: ["PENDING", "OVERDUE"] } },
    });

    const tenantUpdate: Prisma.TenantUpdateInput = {
      status: remainingOpen > 0 ? "PAST_DUE" : "ACTIVE",
    };

    if (saveMethodOnFile) {
      await persistStripePaymentMethodFromIntent(stripe, intent, tenantId, {
        saveMethodOnFile,
        enrollAutopay,
      });
    } else if (enrollAutopay) {
      tenantUpdate.autoPayEnabled = true;
      await tx.tenant.update({ where: { id: tenantId }, data: tenantUpdate });
      return { paidNow: true };
    }

    await tx.tenant.update({ where: { id: tenantId }, data: tenantUpdate });

    return { paidNow: true };
  });

  if (paidNow) {
    void notifyPaymentSettledSideEffects({
      invoiceId,
      tenantId,
      amount: intent.amount / 100,
      method: "Stripe",
      ownerIdHint: ownerId.trim() || null,
    }).catch(() => {});
  }
}
