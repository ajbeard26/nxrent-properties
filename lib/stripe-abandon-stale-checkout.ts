import type { PrismaClient } from "@/generated/prisma/client";
import type Stripe from "stripe";
import { handleStripeTenantPaymentIntent } from "@/lib/handle-stripe-tenant-payment-intent";
import { stripePaymentIntentShouldReconcile } from "@/lib/reconcile-tenant-invoice-payments";
import { recoveryNextAtAfterStage } from "@/lib/payment-recovery-schedule";

const ABANDONABLE_PI_STATUSES = new Set([
  "requires_payment_method",
  "requires_confirmation",
  "requires_action",
]);

type AbandonPortalStripeCheckoutResult = {
  abandoned: boolean;
  reconciled: boolean;
};

/** Void one renter checkout row when they close Stripe Elements / Payment Sheet without paying. */
export async function abandonPortalStripeCheckoutPayment(
  db: PrismaClient,
  tenantId: string,
  paymentId: string,
  stripe?: Stripe | null,
): Promise<AbandonPortalStripeCheckoutResult> {
  const row = await db.payment.findFirst({
    where: {
      id: paymentId,
      tenantId,
      recordStatus: { in: ["PENDING", "FAILED"] },
      stripePaymentIntentId: { not: null },
      method: { in: ["CARD", "ACH"] },
    },
    select: { id: true, stripePaymentIntentId: true, recordStatus: true, recoveryReason: true },
  });
  if (!row) return { abandoned: false, reconciled: false };
  if (row.recordStatus === "FAILED" && row.recoveryReason === "ABANDONED") {
    return { abandoned: false, reconciled: false };
  }

  const piId = row.stripePaymentIntentId?.trim();
  if (stripe && piId) {
    try {
      const pi = await stripe.paymentIntents.retrieve(piId);
      if (stripePaymentIntentShouldReconcile(pi.status)) {
        await handleStripeTenantPaymentIntent(stripe, pi);
        return { abandoned: false, reconciled: true };
      }
      if (!ABANDONABLE_PI_STATUSES.has(pi.status)) {
        return { abandoned: false, reconciled: false };
      }
      await stripe.paymentIntents.cancel(piId);
    } catch {
      return { abandoned: false, reconciled: false };
    }
  }

  await db.payment.update({
    where: { id: row.id },
    data: {
      recordStatus: "FAILED",
      recoveryReason: "ABANDONED",
      recoveryStage: 0,
      recoveryNextAt: recoveryNextAtAfterStage(0, new Date(), "ABANDONED"),
      recoveryResolvedAt: null,
      note: "Stripe checkout not completed (closed by renter)",
    },
  });
  return { abandoned: true, reconciled: false };
}

/** Mark in-flight Stripe card/ACH checkout rows failed so renters can start fresh (mirrors Square hosted cleanup). */
export async function abandonStaleStripeCheckoutIntents(
  db: PrismaClient,
  invoiceId: string,
  stripe?: Stripe | null,
): Promise<number> {
  const pending = await db.payment.findMany({
    where: {
      invoiceId,
      recordStatus: "PENDING",
      stripePaymentIntentId: { not: null },
      method: { in: ["CARD", "ACH"] },
    },
    select: { id: true, stripePaymentIntentId: true },
  });

  if (!pending.length) return 0;

  const abandonIds: string[] = [];

  if (stripe) {
    await Promise.all(
      pending.map(async (row) => {
        const piId = row.stripePaymentIntentId?.trim();
        if (!piId) return;
        try {
          const pi = await stripe.paymentIntents.retrieve(piId);
          if (ABANDONABLE_PI_STATUSES.has(pi.status)) {
            await stripe.paymentIntents.cancel(piId);
            abandonIds.push(row.id);
          } else if (pi.status === "canceled") {
            abandonIds.push(row.id);
          }
        } catch {
          abandonIds.push(row.id);
        }
      }),
    );
  } else {
    abandonIds.push(...pending.map((r) => r.id));
  }

  if (!abandonIds.length) return 0;

  const res = await db.payment.updateMany({
    where: { id: { in: abandonIds } },
    data: {
      recordStatus: "FAILED",
      recoveryReason: "ABANDONED",
      recoveryStage: 0,
      recoveryNextAt: recoveryNextAtAfterStage(0, new Date(), "ABANDONED"),
      recoveryResolvedAt: null,
      note: "Stripe checkout not completed (new checkout started)",
    },
  });
  return res.count;
}
