import type Stripe from "stripe";
import { stripeExpandableId } from "@/lib/stripe-invoice-helpers";
import { stripeIdempotencyKey } from "@/lib/stripe-idempotency";

const DEFAULT_CATCHUP_CENTS = 3300;
/** Paid latest-invoice amounts under this are prorations, not a plan renewal. */
const MIN_PLAN_COLLECTION_CENTS = 500;

/** True when cents look like an NXRENT plan renewal. $0.78-style prorations are not. */
export function isMeaningfulOwnerPlanCollection(amountPaid: number): boolean {
  return Math.round(Number(amountPaid) || 0) >= MIN_PLAN_COLLECTION_CENTS;
}

function customerIdOf(sub: Stripe.Subscription): string {
  return typeof sub.customer === "string" ? sub.customer : sub.customer.id;
}

function paymentMethodIdOf(sub: Stripe.Subscription): string | null {
  const fromDefault = stripeExpandableId(sub.default_payment_method);
  if (fromDefault) return fromDefault;
  if (typeof sub.default_source === "string") return sub.default_source;
  return null;
}

function readPaid(sub: Stripe.Subscription): number {
  const latest = sub.latest_invoice;
  if (!latest || typeof latest === "string") return 0;
  return Number(latest.amount_paid ?? 0);
}

function readInvoiceId(sub: Stripe.Subscription): string | undefined {
  const latest = sub.latest_invoice;
  if (!latest) return undefined;
  return typeof latest === "string" ? latest : latest.id;
}

function readLatestInvoice(sub: Stripe.Subscription): Stripe.Invoice | null {
  const latest = sub.latest_invoice;
  return latest && typeof latest === "object" ? latest : null;
}

async function resolvePaymentMethod(
  stripe: Stripe,
  sub: Stripe.Subscription,
): Promise<string | null> {
  let paymentMethod = paymentMethodIdOf(sub);
  const customer = customerIdOf(sub);
  if (paymentMethod) return paymentMethod;

  const cust = await stripe.customers.retrieve(customer, {
    expand: ["invoice_settings.default_payment_method"],
  });
  if (cust.deleted) return null;

  const invDefault = cust.invoice_settings?.default_payment_method;
  paymentMethod =
    stripeExpandableId(invDefault) ??
    (typeof cust.default_source === "string" ? cust.default_source : null);

  if (!paymentMethod) {
    const pms = await stripe.paymentMethods.list({
      customer,
      type: "card",
      limit: 1,
    });
    paymentMethod = pms.data[0]?.id ?? null;
  }
  return paymentMethod;
}

async function payOpenOrCreateCatchUpInvoice(opts: {
  stripe: Stripe;
  customer: string;
  paymentMethod: string;
  amountCents: number;
  description: string;
  ownerId: string;
  cycleKey: string;
}): Promise<Stripe.Invoice> {
  const recentPaid = await opts.stripe.invoices.list({
    customer: opts.customer,
    status: "paid",
    limit: 10,
  });
  const coverMs = 25 * 24 * 60 * 60 * 1000;
  const alreadyPaid = recentPaid.data.find((invoice) => {
    const paidAt =
      typeof invoice.status_transitions?.paid_at === "number"
        ? invoice.status_transitions.paid_at * 1000
        : 0;
    const sameOwner = invoice.metadata?.ownerId === opts.ownerId;
    const catchUp = invoice.metadata?.kind === "nxrent_owner_catchup";
    const sameCycle = invoice.metadata?.cycleKey === opts.cycleKey;
    return (
      (sameOwner && (catchUp || sameCycle)) &&
      (invoice.amount_paid ?? 0) >= 500 &&
      paidAt > 0 &&
      Date.now() - paidAt < coverMs
    );
  });
  if (alreadyPaid) return alreadyPaid;

  const open = await opts.stripe.invoices.list({
    customer: opts.customer,
    status: "open",
    limit: 5,
  });
  for (const existing of open.data) {
    if ((existing.amount_due ?? 0) <= 0) continue;
    try {
      return await opts.stripe.invoices.pay(
        existing.id,
        { payment_method: opts.paymentMethod },
        { idempotencyKey: stripeIdempotencyKey("ownercatchpay", existing.id) },
      );
    } catch {
      // try next / create new
    }
  }

  const cycle = `${opts.ownerId}-${opts.cycleKey}`;
  await opts.stripe.invoiceItems.create(
    {
      customer: opts.customer,
      amount: opts.amountCents,
      currency: "usd",
      description: opts.description,
      metadata: {
        kind: "nxrent_owner_catchup",
        ownerId: opts.ownerId,
        cycleKey: opts.cycleKey,
      },
    },
    { idempotencyKey: stripeIdempotencyKey("ownercatchitem", cycle) },
  );
  let catchUp = await opts.stripe.invoices.create(
    {
      customer: opts.customer,
      auto_advance: true,
      collection_method: "charge_automatically",
      pending_invoice_items_behavior: "include",
      default_payment_method: opts.paymentMethod,
      metadata: {
        kind: "nxrent_owner_catchup",
        ownerId: opts.ownerId,
        cycleKey: opts.cycleKey,
      },
    },
    { idempotencyKey: stripeIdempotencyKey("ownercatchinv", cycle) },
  );
  if (catchUp.status === "draft") {
    catchUp = await opts.stripe.invoices.finalizeInvoice(catchUp.id, undefined, {
      idempotencyKey: stripeIdempotencyKey("ownercatchfin", catchUp.id),
    });
  }
  if (catchUp.status !== "paid" && (catchUp.amount_due ?? 0) > 0) {
    catchUp = await opts.stripe.invoices.pay(
      catchUp.id,
      { payment_method: opts.paymentMethod },
      { idempotencyKey: stripeIdempotencyKey("ownercatchpay", catchUp.id) },
    );
  }
  return catchUp;
}

type OwnerPlanChargeStripeInput = {
  stripe: Stripe;
  subscriptionId: string;
  ownerId: string;
  selectedPlan: string | null;
  lastAmountCents: number | null;
  lastPlan: string | null;
  /** Expected renewal day (YYYY-MM-DD). Same cycle retries the same Stripe invoice. */
  cycleKey: string;
  /**
   * When true, a failed or tiny cycle reset does not create a separate catch-up invoice.
   * Use this when a second invoice would stack on the subscription's own upcoming renewal.
   */
  anchorOnly?: boolean;
  /**
   * Clear a scheduled cancellation in the same update as the cycle reset.
   * Stripe rejects a request that sends both cancel_at and cancel_at_period_end.
   */
  clearScheduledCancel?: "cancel_at" | "period_end";
};

type OwnerPlanChargeStripeResult =
  | {
      ok: true;
      sub: Stripe.Subscription;
      amountPaid: number;
      invoiceId: string | undefined;
      paidInvoice: Stripe.Invoice | null;
      customerId: string;
    }
  | { ok: false; error: string; canceledStatus?: string };

/**
 * Collect a missed NXRENT plan cycle on a live Stripe subscription:
 * end open trials, ensure default PM, billing_cycle_anchor=now, else catch-up invoice.
 */
export async function chargeOwnerPlanMissedCycleOnStripe(
  input: OwnerPlanChargeStripeInput,
): Promise<OwnerPlanChargeStripeResult> {
  const { stripe, subscriptionId } = input;

  let live: Stripe.Subscription;
  try {
    live = await stripe.subscriptions.retrieve(subscriptionId, {
      expand: ["latest_invoice", "items.data.price", "default_payment_method"],
    });
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Stripe subscription retrieve failed",
    };
  }

  const status = (live.status || "").trim().toLowerCase();
  if (status === "canceled" || status === "incomplete_expired") {
    return {
      ok: false,
      error:
        "Stripe subscription is canceled. Have the owner re-subscribe from Billing, then retry Charge now if needed.",
      canceledStatus: status,
    };
  }

  try {
    const hasFutureTrial =
      typeof live.trial_end === "number" && live.trial_end * 1000 > Date.now();

    if (status === "trialing" || hasFutureTrial) {
      await stripe.subscriptions.update(subscriptionId, {
        trial_end: "now",
        proration_behavior: "none",
        collection_method: "charge_automatically",
      });
    }

    let sub = await stripe.subscriptions.retrieve(subscriptionId, {
      expand: ["latest_invoice", "items.data.price", "default_payment_method"],
    });

    let amountPaid = readPaid(sub);
    let invoiceId = readInvoiceId(sub);
    let paidInvoice = readLatestInvoice(sub);

    const paymentMethod = await resolvePaymentMethod(stripe, sub);
    if (!paymentMethod) {
      return {
        ok: false,
        error:
          "No card on file for this Stripe customer. Have the owner update billing, then Charge now again.",
      };
    }

    const customer = customerIdOf(sub);
    await stripe.customers.update(customer, {
      invoice_settings: { default_payment_method: paymentMethod },
    });
    if (paymentMethodIdOf(sub) !== paymentMethod) {
      await stripe.subscriptions.update(subscriptionId, {
        default_payment_method: paymentMethod,
      });
      sub = await stripe.subscriptions.retrieve(subscriptionId, {
        expand: ["latest_invoice", "items.data.price", "default_payment_method"],
      });
      amountPaid = readPaid(sub);
      invoiceId = readInvoiceId(sub);
      paidInvoice = readLatestInvoice(sub);
    }

    if (!isMeaningfulOwnerPlanCollection(amountPaid)) {
      let anchorError: string | null = null;
      const previousInvoiceId = invoiceId;
      try {
        await stripe.subscriptions.update(
          subscriptionId,
          {
            billing_cycle_anchor: "now",
            proration_behavior: "none",
            collection_method: "charge_automatically",
            ...(input.clearScheduledCancel === "cancel_at" ? { cancel_at: "" } : {}),
            ...(input.clearScheduledCancel === "period_end"
              ? { cancel_at_period_end: false }
              : {}),
          },
          {
            idempotencyKey: stripeIdempotencyKey(
              "ownercatchanchor",
              `${input.ownerId}-${input.cycleKey}-${input.clearScheduledCancel ?? "keep"}`,
            ),
          },
        );
        sub = await stripe.subscriptions.retrieve(subscriptionId, {
          expand: ["latest_invoice", "items.data.price"],
        });
        amountPaid = readPaid(sub);
        invoiceId = readInvoiceId(sub);
        // A reset that leaves the previous invoice in place did not collect anything.
        if (invoiceId && invoiceId === previousInvoiceId) {
          amountPaid = 0;
          paidInvoice = null;
        }
        const latest = readLatestInvoice(sub);
        if (latest && latest.id !== previousInvoiceId) {
          paidInvoice = latest;
          if (
            !isMeaningfulOwnerPlanCollection(amountPaid) &&
            latest.status !== "paid" &&
            isMeaningfulOwnerPlanCollection(latest.amount_due ?? 0)
          ) {
            const paid = await stripe.invoices.pay(
              latest.id,
              { payment_method: paymentMethod },
              { idempotencyKey: stripeIdempotencyKey("ownercatchpay", latest.id) },
            );
            amountPaid = paid.amount_paid ?? 0;
            invoiceId = paid.id;
            paidInvoice = paid;
          }
        }
      } catch (e) {
        anchorError = e instanceof Error ? e.message : "billing cycle reset failed";
      }

      if (!isMeaningfulOwnerPlanCollection(amountPaid) && input.anchorOnly) {
        return {
          ok: false,
          error: anchorError
            ? `Cycle reset did not collect the renewal (${anchorError})`
            : `Cycle reset collected ${amountPaid}¢ on ${invoiceId ?? "n/a"}, below the renewal amount. No separate catch-up invoice was created.`,
        };
      }
    }

    if (!isMeaningfulOwnerPlanCollection(amountPaid)) {
      const priceUnit =
        sub.items?.data?.[0]?.price && typeof sub.items.data[0].price === "object"
          ? Number(sub.items.data[0].price.unit_amount ?? 0)
          : 0;
      const catchUpCents =
        input.lastAmountCents && input.lastAmountCents > 0
          ? input.lastAmountCents
          : priceUnit > 0
            ? priceUnit
            : DEFAULT_CATCHUP_CENTS;

      paidInvoice = await payOpenOrCreateCatchUpInvoice({
        stripe,
        customer,
        paymentMethod,
        amountCents: catchUpCents,
        description: `NXRENT ${input.selectedPlan || input.lastPlan || "plan"} catch-up (missed renewal)`,
        ownerId: input.ownerId,
        cycleKey: input.cycleKey,
      });
      amountPaid = paidInvoice.amount_paid ?? 0;
      invoiceId = paidInvoice.id;

      if (!isMeaningfulOwnerPlanCollection(amountPaid)) {
        return {
          ok: false,
          error: `Catch-up invoice ${invoiceId ?? "n/a"} collected ${amountPaid}¢, below the renewal amount. Check the card on Stripe.`,
        };
      }
    }

    return {
      ok: true,
      sub,
      amountPaid,
      invoiceId,
      paidInvoice,
      customerId: customer,
    };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Stripe subscription update failed",
    };
  }
}

export function getSubscriptionPeriodEnd(sub: Stripe.Subscription): Date | null {
  const raw = sub.items?.data?.[0]?.current_period_end;
  return typeof raw === "number" ? new Date(raw * 1000) : null;
}
