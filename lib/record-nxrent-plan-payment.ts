import "server-only";

import { prisma, prismaNxrentPlanPayment } from "@/lib/prisma";
import { notifyAdminNxrentPlanPaid } from "@/lib/email";
import { pickExistingPlanPayment, planPaidDedupeKey } from "@/lib/notification-idempotency";
import { sendOwnerAlertSms } from "@/lib/sms";
import {
  asOwnerPlanTier,
  nxrentPlanPaymentHeadline,
  shouldRecordNxrentPlanPayment,
  type NxrentPlanPaymentSource,
} from "@/lib/nxrent-plan-payment";

type RecordNxrentPlanPaymentInput = {
  ownerId: string;
  amountCents: number;
  currency?: string | null;
  plan: string | null | undefined;
  source: NxrentPlanPaymentSource;
  billingReason?: string | null;
  stripeInvoiceId?: string | null;
  stripePaymentIntentId?: string | null;
  stripeCheckoutSessionId?: string | null;
  stripeCustomerId?: string | null;
  invoiceNumber?: string | null;
  salonNameSnapshot?: string | null;
  ownerName?: string | null;
  ownerEmail?: string | null;
  paidAt: Date;
};

function trimId(value: string | null | undefined): string | null {
  const next = value?.trim() || "";
  return next || null;
}

/** Store a paid NXRENT plan charge and email staff. Idempotent on Stripe invoice/session ids. */
export async function recordNxrentPlanPayment(
  input: RecordNxrentPlanPaymentInput,
): Promise<{ id: string; created: boolean } | null> {
  if (!shouldRecordNxrentPlanPayment(input.amountCents)) return null;
  const ownerId = trimId(input.ownerId);
  if (!ownerId) return null;

  const stripeInvoiceId = trimId(input.stripeInvoiceId);
  const stripeCheckoutSessionId = trimId(input.stripeCheckoutSessionId);
  const stripePaymentIntentId = trimId(input.stripePaymentIntentId);
  if (!stripeInvoiceId && !stripeCheckoutSessionId && !stripePaymentIntentId) return null;

  const candidates = await prismaNxrentPlanPayment.findMany({
    where: {
      OR: [
        ...(stripeInvoiceId ? [{ stripeInvoiceId }] : []),
        ...(stripeCheckoutSessionId ? [{ stripeCheckoutSessionId }] : []),
        ...(stripePaymentIntentId ? [{ stripePaymentIntentId }] : []),
      ],
    },
    select: {
      id: true,
      staffNotifiedAt: true,
      stripeInvoiceId: true,
      stripeCheckoutSessionId: true,
      stripePaymentIntentId: true,
    },
    take: 8,
  });
  const existing = pickExistingPlanPayment(
    { stripeInvoiceId, stripeCheckoutSessionId, stripePaymentIntentId },
    candidates,
  );

  const row =
    existing ??
    (await prismaNxrentPlanPayment.create({
      data: {
        ownerId,
        amountCents: Math.round(input.amountCents),
        currency: (input.currency || "usd").trim().toLowerCase() || "usd",
        plan: asOwnerPlanTier(input.plan),
        source: input.source,
        billingReason: trimId(input.billingReason),
        stripeInvoiceId,
        stripePaymentIntentId: trimId(input.stripePaymentIntentId),
        stripeCheckoutSessionId,
        stripeCustomerId: trimId(input.stripeCustomerId),
        invoiceNumber: trimId(input.invoiceNumber),
        salonNameSnapshot: trimId(input.salonNameSnapshot),
        paidAt: input.paidAt,
      },
      select: { id: true, staffNotifiedAt: true },
    }));

  if (!row.staffNotifiedAt) {
    const sent = await notifyAdminNxrentPlanPaid({
      ownerId,
      paymentId: row.id,
      ownerName: input.ownerName,
      ownerEmail: input.ownerEmail,
      salonName: input.salonNameSnapshot,
      plan: input.plan,
      amountCents: input.amountCents,
      paidAt: input.paidAt,
      invoiceNumber: input.invoiceNumber,
      stripeInvoiceId,
      headline: nxrentPlanPaymentHeadline({
        salonName: input.salonNameSnapshot,
        plan: input.plan,
        amountCents: input.amountCents,
      }),
    });
    if (sent.ok) {
      await prismaNxrentPlanPayment.update({
        where: { id: row.id },
        data: { staffNotifiedAt: new Date() },
      });
    }
  }

  if (!existing) {
    const owner = await prisma.salonOwner.findUnique({
      where: { id: ownerId },
      select: {
        id: true,
        salonName: true,
        ownerSmsPhone: true,
        ownerSmsAlertsEnabled: true,
        ownerSmsPaymentReceivedEnabled: true,
        ownerSmsBillingEnabled: true,
        ownerSmsConsentAt: true,
      },
    });
    if (owner) {
      await sendOwnerAlertSms({
        owner,
        category: "billing",
        type: "sms_owner_plan_payment_received",
        body: `NXRENT: We received your $${(input.amountCents / 100).toFixed(2)} plan payment for ${owner.salonName ?? "your workspace"}.`,
      });
    }
  }

  return { id: row.id, created: !existing };
}
