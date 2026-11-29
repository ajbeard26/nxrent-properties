import { closureMayReactivate, VOLUNTARY_CLOSURE_REASON } from "@/lib/workspace-closure-policy";
import { randomUUID } from "node:crypto";
import type Stripe from "stripe";
import type { Prisma, OwnerBillingSubscription } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getPlatformStripe } from "@/lib/stripe-server";
import { recordNxrentPlanPayment } from "@/lib/record-nxrent-plan-payment";
import { isAutomatedBillingStandingNote } from "@/lib/owner-billing-standing-constants";
import { resolvePlanTierFromStripePriceId } from "@/lib/stripe-plan-prices";
import { invoicePaymentIntentId } from "@/lib/stripe-invoice-helpers";
import { recordIntroFromStripeInvoice } from "@/lib/customer-eligibility";
import { ownerInvoiceSubscriptionId, ownerRecoveryDeadlines, ownerRecoveryStatus,
  canRestoreOwnerSubscription, ownerProviderPeriod, mayGrantOwnerBillingGrace, ownerContractAdoptionMode } from "@/lib/owner-billing-lifecycle-policy";

import { executeOwnerRecoveryRetry } from "@/lib/owner-billing-retry";

const BILLING_NOTE = "NXRENT subscription payment recovery: ";
const OWNER_CANCELED_MESSAGE = "Your NXRENT subscription has been canceled. Your workspace data is preserved. Select a new plan to reactivate your workspace.";
type Tx = Prisma.TransactionClient;

/** Older live subscriptions can lack kind metadata. Classify only through the
 * saved owner pointer/history AND matching platform customer; never by a name
 * or by an arbitrary invoice on the customer. This does not mutate Stripe. */
export async function ownerContractContext(sub: Stripe.Subscription): Promise<Stripe.Subscription | null> {
  if (sub.metadata.kind === "nxrent_owner_subscription") return sub;
  if (sub.metadata.kind) return null;
  const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const known = await prisma.ownerBillingSubscription.findUnique({ where: { providerSubscriptionId: sub.id } });
  const owner = known ? null : await prisma.salonOwner.findFirst({ where: { stripeSubscriptionId: sub.id, stripeCustomerIdPlatform: customer }, select: { id: true } });
  const ownerId = known?.providerCustomerId === customer ? known.ownerId : owner?.id;
  return ownerId ? { ...sub, metadata: { ...sub.metadata, kind: "nxrent_owner_subscription", ownerId } } : null;
}

export async function billingEvent(tx: Tx, row: OwnerBillingSubscription, kind: string, detail: string, episode: string, notify = true) {
  await tx.ownerBillingEvent.upsert({
    where: { dedupeKey: `${row.id}:${episode}:${kind}` }, update: {},
    create: { subscriptionId: row.id, dedupeKey: `${row.id}:${episode}:${kind}`, kind, detail, notify },
  });
}

/** Import only the owner's existing pointer, or a new checkout's verified contract.
 * Old subscription events can never claim the active slot after replacement. */
async function adoptOwnerBillingSubscription(stripe: Stripe, sub: Stripe.Subscription, checkout = false) {
  const context = await ownerContractContext(sub);
  if (!context) return null;
  sub = context;
  const ownerId = sub.metadata.ownerId;
  if (!ownerId) return null;
  const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const known = await prisma.ownerBillingSubscription.findUnique({ where: { providerSubscriptionId: sub.id } });
  if (known) return known;
  const plan = await resolvePlanTierFromStripePriceId(sub.items.data[0]?.price.id);
  const checkoutInvoice = checkout ? (typeof sub.latest_invoice === "string" ? await stripe.invoices.retrieve(sub.latest_invoice) : sub.latest_invoice) : null;
  return prisma.$transaction(async (tx) => {
    // Serialize adoption and checkout reservation against this workspace identity.
    await tx.$queryRaw`SELECT id FROM "SalonOwner" WHERE id = ${ownerId} FOR UPDATE`;
    const owner = await tx.salonOwner.findUnique({ where: { id: ownerId } });
    if (!owner || owner.isGuidedSandbox && !owner.sandboxConvertedAt) return null;
    if (owner.closureRequestedAt) {
      const closure = await tx.workspaceClosureRecord.findUnique({ where: { activeOwnerId: ownerId } });
      if (owner.closureReason !== VOLUNTARY_CLOSURE_REASON || !closure || !checkout || !closureMayReactivate({ status: closure.status,
        cancellationVerified: !!closure.billingVerifiedAt, paid: checkoutInvoice?.status === "paid", providerStatus: sub.status,
        previousSubscriptionId: closure.previousSubscriptionId, newSubscriptionId: sub.id,
        permanentDeletion: !!await tx.workspaceClosureJob.findUnique({ where: { ownerId }, select: { id: true } }),
      })) return null;
    }
    if (owner.stripeCustomerIdPlatform && owner.stripeCustomerIdPlatform !== customer) throw new Error("Subscription customer mismatch");
    const again = await tx.ownerBillingSubscription.findUnique({ where: { providerSubscriptionId: sub.id } });
    if (again) return again;
    const mode = ownerContractAdoptionMode({ checkoutConfirmed: checkout, storedProviderId: owner.stripeSubscriptionId, incomingId: sub.id, providerStatus: sub.status });
    if (mode === "ignore") {
      const currentContract = await tx.ownerBillingSubscription.findUnique({ where: { currentOwnerId: ownerId } });
      if (currentContract) await billingEvent(tx, currentContract, "provider_contract_review", `Unlinked provider subscription ${sub.id} (${sub.status}) requires reconciliation. Current workspace access was not changed.`, sub.id, false);
      return null;
    }
    const current = await tx.ownerBillingSubscription.findUnique({ where: { currentOwnerId: ownerId } });
    if (mode === "current" && current && !current.canceledAt) throw new Error("Workspace already has a subscription");
    // New contracts require verified payment; trial enrollment keeps its existing semantics.
    if (checkout && sub.status !== "active" && sub.status !== "trialing") throw new Error("Subscription payment is not confirmed");
    if (mode === "current" && current) await tx.ownerBillingSubscription.update({ where: { id: current.id }, data: { currentOwnerId: null } });
    const item = sub.items.data[0];
    const canceledAt = ["canceled", "incomplete_expired"].includes(sub.status) ? new Date((sub.canceled_at ?? sub.ended_at ?? Math.floor(Date.now() / 1000)) * 1000) : null;
    const row = await tx.ownerBillingSubscription.create({ data: {
      ownerId, currentOwnerId: mode === "current" ? ownerId : null, providerSubscriptionId: sub.id, providerCustomerId: customer,
      planId: plan ?? owner.selectedPlan, providerStatus: sub.status,
      status: canceledAt ? "canceled" : sub.status === "active" || sub.status === "trialing" ? "active" : "past_due",
      canceledAt, reactivatedAt: checkout && (current?.canceledAt || owner.stripeSubscriptionStatus === "canceled" || owner.returningCustomer) ? (item ? new Date(item.current_period_start * 1000) : new Date()) : null,
      ...ownerProviderPeriod(item),
    } });
    if (mode === "current") await tx.salonOwner.update({ where: { id: ownerId }, data: {
      stripeSubscriptionId: sub.id, stripeCustomerIdPlatform: customer,
      stripeSubscriptionStatus: sub.status,
      ...(checkout && sub.metadata.introductoryPromotionApplied === "false" ? { foundingDiscountApplied: false, foundingDiscountPercent: 0 } : {}),
    } });
    await billingEvent(tx, row, "imported", "Subscription history initialized; payment records preserved.", sub.id, false);
    return row;
  });
}

export async function withOwnerBillingLease<T>(id: string, work: (row: OwnerBillingSubscription, stripe: Stripe) => Promise<T>): Promise<T> {
  const token = randomUUID();
  const now = new Date();
  const claim = await prisma.ownerBillingSubscription.updateMany({
    where: { id, OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] },
    data: { leaseToken: token, leaseUntil: new Date(now.getTime() + 180_000) },
  });
  if (!claim.count) throw new Error("Billing reconciliation already running; retry shortly");
  const heartbeat = setInterval(() => {
    void prisma.ownerBillingSubscription.updateMany({ where: { id, leaseToken: token }, data: {
      leaseUntil: new Date(Date.now() + 180_000),
    } }).catch((error) => console.error("[owner-billing-lease]", id, error));
  }, 30_000);
  try {
    const row = await prisma.ownerBillingSubscription.findUniqueOrThrow({ where: { id } });
    const stripe = await getPlatformStripe({ timeout: 8_000, maxNetworkRetries: 0 });
    if (!stripe) throw new Error("Platform Stripe is not configured");
    return await work(row, stripe);
  } catch (error) {
    await prisma.ownerBillingSubscription.updateMany({ where: { id, leaseToken: token }, data: {
      lastError: error instanceof Error ? error.message.slice(0, 500) : "Billing reconciliation failed",
      lastReconciledAt: new Date(),
    } });
    throw error;
  } finally {
    clearInterval(heartbeat);
    await prisma.ownerBillingSubscription.updateMany({ where: { id, leaseToken: token }, data: { leaseToken: null, leaseUntil: null } });
  }
}

/** Must run inside the shared lease. Always retrieve live state, even for webhooks. */
async function reconcileLeased(row: OwnerBillingSubscription, stripe: Stripe, failure?: { invoiceId: string; at?: Date }, collect = true) {
  const now = new Date();
  let sub = await stripe.subscriptions.retrieve(row.providerSubscriptionId);
  // Fetch all open invoices, not just latest_invoice (which can be a tiny proration).
  const open: Stripe.Invoice[] = [];
  for (const status of ["open", "uncollectible"] as const) {
    for await (const invoice of stripe.invoices.list({ subscription: sub.id, status, limit: 100 })) open.push(invoice);
  }
  if (failure && !open.some((i) => i.id === failure.invoiceId)) {
    const live = await stripe.invoices.retrieve(failure.invoiceId);
    if (ownerInvoiceSubscriptionId(live) !== sub.id) throw new Error("Invoice subscription mismatch");
    open.unshift(live);
  }
  for (const invoice of open) {
    const recorded = await prisma.ownerBillingInvoice.findUnique({ where: { providerInvoiceId: invoice.id } });
    let failedAt = recorded?.failedAt ?? (failure?.invoiceId === invoice.id ? failure.at ?? null : null);
    if (failure?.invoiceId === invoice.id && failedAt && failure.at && failure.at < failedAt) failedAt = failure.at;
    if (["open", "uncollectible"].includes(invoice.status ?? "") && !recorded?.failedAt && invoice.attempted && invoice.attempt_count > 0) {
      // Invoice creation is NOT a payment failure timestamp. Stripe keeps
      // events for 30 days; older unknown failures require explicit review.
      for await (const event of stripe.events.list({ type: "invoice.payment_failed", created: { gte: invoice.created }, limit: 100 })) {
        if ((event.data.object as Stripe.Invoice).id === invoice.id) {
          const at = new Date(event.created * 1000);
          if (!failedAt || at < failedAt) failedAt = at;
        }
      }
      if (!failedAt) throw new Error(`Original failure timestamp unavailable for ${invoice.id}; review before recovery or cancellation`);
    }
    if (failedAt && invoice.auto_advance && sub.status !== "canceled") {
      // NXRENT owns this invoice's retry schedule. Prevent competing Stripe dunning.
      await stripe.invoices.update(invoice.id, { auto_advance: false });
    }
    await prisma.ownerBillingInvoice.upsert({ where: { providerInvoiceId: invoice.id },
      create: { subscriptionId: row.id, providerInvoiceId: invoice.id, status: invoice.status ?? "open",
        amountRemaining: invoice.amount_remaining, currency: invoice.currency, failedAt,
        paidAt: invoice.status_transitions.paid_at ? new Date(invoice.status_transitions.paid_at * 1000) : null,
        hostedInvoiceUrl: invoice.hosted_invoice_url, invoicePdf: invoice.invoice_pdf },
      update: { status: invoice.status ?? "open", amountRemaining: invoice.amount_remaining,
        paidAt: invoice.status_transitions.paid_at ? new Date(invoice.status_transitions.paid_at * 1000) : null,
        failedAt, hostedInvoiceUrl: invoice.hosted_invoice_url, invoicePdf: invoice.invoice_pdf },
    });
    if (invoice.status === "paid") await recordOwnerInvoicePayment(row, invoice, stripe);
  }
  // Reconcile tracked invoices even when they have disappeared from the open list.
  const tracked = await prisma.ownerBillingInvoice.findMany({ where: { subscriptionId: row.id, status: { not: "paid" } } });
  for (const inv of tracked) {
    let live = open.find((i) => i.id === inv.providerInvoiceId) ?? await stripe.invoices.retrieve(inv.providerInvoiceId);
    if (inv.failedAt && now < ownerRecoveryDeadlines(inv.failedAt).cancelAt && live.status === "open" && collect && !row.canceledAt && sub.status !== "canceled") {
      const retryAt = ownerRecoveryDeadlines(inv.failedAt).nextRetryAt;
      live = await executeOwnerRecoveryRetry({ now, retryAt, invoice: live, attempt: inv,
        persist: (data) => prisma.ownerBillingInvoice.update({ where: { id: inv.id }, data }),
        pay: (id, idempotencyKey) => stripe.invoices.pay(id, {}, { idempotencyKey }),
        retrieve: (id) => stripe.invoices.retrieve(id),
      });
    }
    await prisma.ownerBillingInvoice.update({ where: { id: inv.id }, data: {
      status: live.status ?? "open", amountRemaining: live.amount_remaining,
      paidAt: live.status_transitions.paid_at ? new Date(live.status_transitions.paid_at * 1000) : null,
      hostedInvoiceUrl: live.hosted_invoice_url, invoicePdf: live.invoice_pdf,
    } });
    if (live.status === "paid") await recordOwnerInvoicePayment(row, live, stripe);
  }
  const invoices = await prisma.ownerBillingInvoice.findMany({ where: { subscriptionId: row.id }, orderBy: { failedAt: "asc" } });
  const outstanding = invoices.filter((i) => i.status !== "paid" && i.amountRemaining > 0);
  const unpaid = outstanding.filter((i) => i.failedAt);
  // Void/uncollectible never silently clears a debt or grants workspace access.
  const earliest = unpaid[0]?.failedAt ?? null;
  const failedAt = outstanding.length && row.originalPaymentFailedAt && (!earliest || row.originalPaymentFailedAt < earliest)
    ? row.originalPaymentFailedAt : earliest;
  const deadlines = failedAt ? ownerRecoveryDeadlines(failedAt) : null;
  let providerCanceled = sub.status === "canceled" || sub.status === "incomplete_expired";
  const shouldCancel = !!deadlines && now >= deadlines.cancelAt;
  if (shouldCancel && !providerCanceled && collect) {
    // Narrow the manual-payment race immediately before ending the contract.
    // A changed invoice restarts reconciliation, rather than canceling based on
    // the earlier snapshot. The provider remains authoritative.
    for (const invoice of unpaid) {
      const fresh = await stripe.invoices.retrieve(invoice.providerInvoiceId);
      if (fresh.status === "paid" || fresh.amount_remaining !== invoice.amountRemaining) {
        return reconcileLeased(row, stripe, undefined, collect);
      }
    }
    // Stripe cancellation is naturally idempotent. A timeout leaves a durable due job.
    try {
      sub = await stripe.subscriptions.cancel(sub.id, { invoice_now: false, prorate: false });
      providerCanceled = sub.status === "canceled";
    } catch (error) {
      // Remain restricted while cancellation is retried; never pretend the
      // provider contract has ended when a timeout leaves that uncertain.
      await prisma.$transaction(async (tx) => {
        await tx.ownerBillingSubscription.updateMany({ where: { id: row.id, leaseToken: row.leaseToken }, data: {
          status: "suspended", originalPaymentFailedAt: failedAt, ...deadlines,
          lastError: "Provider cancellation failed; reconciliation will retry",
        } });
        await tx.salonOwner.updateMany({ where: { id: row.ownerId, stripeSubscriptionId: row.providerSubscriptionId,
          closureRequestedAt: null, OR: [{ workspaceStanding: "ACTIVE" }, { workspaceStandingNote: { startsWith: BILLING_NOTE } }],
        }, data: { workspaceStanding: "SUSPENDED", workspaceStandingNote: BILLING_NOTE + "Cancellation pending provider confirmation", workspaceStandingSetAt: now } });
      });
      throw error;
    }
  }
  // Re-read provider after any payment attempt; invoice.paid can precede subscription.updated.
  if (!providerCanceled) sub = await stripe.subscriptions.retrieve(sub.id);
  const latestId = typeof sub.latest_invoice === "string" ? sub.latest_invoice : sub.latest_invoice?.id;
  const latest = latestId ? await stripe.invoices.retrieve(latestId) : null;
  if (latest?.status === "paid") await recordOwnerInvoicePayment(row, latest, stripe);
  const recovered = canRestoreOwnerSubscription({ canceledAt: row.canceledAt,
    providerStatus: sub.status, unpaidInvoices: outstanding.length, paidInvoice: latest?.status === "paid" });
  const status = ownerRecoveryStatus({ failedAt, canceled: !!row.canceledAt || providerCanceled,
    retryFailed: unpaid.some((i) => !!i.retryCompletedAt) }, now);
  // Cancellation isn't final locally until the provider confirms; keep suspension on API failure.
  const cancellationPending = status === "canceled" && !providerCanceled && !row.canceledAt;
  const item = sub.items.data[0];
  const plan = await resolvePlanTierFromStripePriceId(item?.price.id);
  await prisma.$transaction(async (tx) => {
    const owned = await tx.ownerBillingSubscription.findFirst({ where: { id: row.id, leaseToken: row.leaseToken, leaseUntil: { gt: new Date() } } });
    if (!owned) throw new Error("Billing lease expired");
    const owner = await tx.salonOwner.findUniqueOrThrow({ where: { id: row.ownerId } });
    const current = row.currentOwnerId === row.ownerId && owner.stripeSubscriptionId === row.providerSubscriptionId;
    const effectiveStatus = cancellationPending ? "suspended" : status === "active" && !recovered && sub.status !== "trialing" ? row.status : status;
    const paidDates = invoices.flatMap((i) => i.paidAt ? [i.paidAt] : []);
    if (latest?.status_transitions.paid_at) paidDates.push(new Date(latest.status_transitions.paid_at * 1000));
    const lastPaid = paidDates.sort((a, b) => b.getTime() - a.getTime())[0] ?? row.lastSuccessfulPaymentAt;
    const updated = await tx.ownerBillingSubscription.update({ where: { id: row.id }, data: {
      status: effectiveStatus, providerStatus: sub.status, planId: plan ?? row.planId,
      ...ownerProviderPeriod(item),
      originalPaymentFailedAt: failedAt, nextRetryAt: deadlines?.nextRetryAt ?? null,
      holdAt: deadlines?.holdAt ?? null, suspendAt: deadlines?.suspendAt ?? null, cancelAt: deadlines?.cancelAt ?? null,
      canceledAt: row.canceledAt ?? (providerCanceled ? new Date((sub.canceled_at ?? now.getTime() / 1000) * 1000) : null),
      lastSuccessfulPaymentAt: lastPaid, lastReconciledAt: now, lastError: cancellationPending ? "Provider cancellation awaits scheduled reconciliation" : null,
    } });
    const episode = failedAt?.toISOString() ?? row.originalPaymentFailedAt?.toISOString() ?? sub.id;
    if (effectiveStatus !== "canceled" && failedAt && !row.originalPaymentFailedAt) await billingEvent(tx, updated, "payment_failed", "Your subscription payment was unsuccessful. Update your payment method or pay the outstanding invoice. Your workspace remains accessible until the recovery retry fails.", episode);
    if (effectiveStatus !== row.status) await billingEvent(tx, updated, effectiveStatus === "active" ? "recovered" : effectiveStatus,
      effectiveStatus === "canceled" ? OWNER_CANCELED_MESSAGE : effectiveStatus === "active" ? "Payment confirmed. Your workspace subscription is active." : `Your subscription is ${effectiveStatus.replaceAll("_", " ")}. Pay your outstanding invoice to restore service.`, episode, effectiveStatus !== "past_due");
    if (recovered && !row.lastSuccessfulPaymentAt && !row.originalPaymentFailedAt) await billingEvent(tx, updated, "activated", "Your new NXRENT subscription is active. Billing follows the new Stripe billing period.", sub.id);
    if (effectiveStatus !== "canceled" && deadlines && now >= new Date(deadlines.suspendAt.getTime() - 24 * 3600_000) && now < deadlines.suspendAt)
      await billingEvent(tx, updated, "suspension_soon", "Your workspace will be suspended within 24 hours unless payment is recovered.", episode);
    if (effectiveStatus !== "canceled" && deadlines && now >= new Date(deadlines.cancelAt.getTime() - 48 * 3600_000) && now < deadlines.cancelAt)
      await billingEvent(tx, updated, "cancellation_soon", "Your subscription will be canceled within 48 hours unless payment is recovered.", episode);
    if (current && recovered && owner.closureReason === VOLUNTARY_CLOSURE_REASON && owner.workspaceStandingNote?.startsWith("Voluntary workspace closure:")) {
      const closure = await tx.workspaceClosureRecord.findUnique({ where: { activeOwnerId: row.ownerId } });
      if (closure && closureMayReactivate({ status: closure.status, cancellationVerified: !!closure.billingVerifiedAt,
        paid: latest?.status === "paid", providerStatus: sub.status, previousSubscriptionId: closure.previousSubscriptionId,
        newSubscriptionId: sub.id, permanentDeletion: !!await tx.workspaceClosureJob.findUnique({ where: { ownerId: row.ownerId }, select: { id: true } }),
      })) {
        await tx.workspaceClosureRecord.update({ where: { id: closure.id }, data: { status: "reactivated", activeOwnerId: null, reactivatedAt: now, reactivationSubscriptionId: sub.id } });
        await tx.salonOwner.update({ where: { id: row.ownerId }, data: { closureRequestedAt: null, closureReason: null, workspaceStanding: "PAYMENT_REQUIRED", workspaceStandingNote: BILLING_NOTE + "Confirming new subscription", workspaceStandingSetAt: now } });
        await tx.ownerWorkspaceAuditLog.create({ data: { ownerId: row.ownerId, action: "workspace.reactivated_after_payment", targetId: closure.id } });
        owner.closureRequestedAt = null;
        owner.workspaceStandingNote = BILLING_NOTE + "Confirming new subscription";
      }
    }
    if (!current || owner.closureRequestedAt) return;
    const automated = owner.workspaceStanding === "ACTIVE" || owner.workspaceStandingNote?.startsWith(BILLING_NOTE) || isAutomatedBillingStandingNote(owner.workspaceStandingNote);
    const grace = mayGrantOwnerBillingGrace({ status: effectiveStatus, failedAt, automatedStanding: !!automated });
    const restrict = ["on_hold", "suspended", "canceled"].includes(effectiveStatus);
    await tx.salonOwner.update({ where: { id: row.ownerId }, data: {
      stripeSubscriptionStatus: sub.status,
      stripeCurrentPeriodEnd: updated.billingPeriodEnd,
      ...(recovered && updated.billingPeriodEnd ? { ownerSubscriptionNextChargeAt: updated.billingPeriodEnd } : {}),
      ...(plan && recovered ? { selectedPlan: plan } : {}),
      ...(item?.price.recurring?.interval === "year" || item?.price.recurring?.interval === "month" ? { billingInterval: item.price.recurring.interval } : {}),
      ...(automated && (restrict || recovered || grace) ? {
        workspaceStanding: restrict ? effectiveStatus === "on_hold" ? "PAYMENT_REQUIRED" : "SUSPENDED" : "ACTIVE",
        workspaceStandingNote: restrict ? BILLING_NOTE + (effectiveStatus === "canceled" ? OWNER_CANCELED_MESSAGE : effectiveStatus) : null,
        workspaceStandingSetAt: now,
      } : {}),
    } });
  });
  return prisma.ownerBillingSubscription.findUniqueOrThrow({ where: { id: row.id } });
}

async function recordOwnerInvoicePayment(row: Pick<OwnerBillingSubscription, "ownerId" | "providerCustomerId">, invoice: Stripe.Invoice, stripe: Stripe) {
  const owner = await prisma.salonOwner.findUniqueOrThrow({ where: { id: row.ownerId } });
  await recordIntroFromStripeInvoice(row.ownerId, invoice, stripe);
  await recordNxrentPlanPayment({ ownerId: row.ownerId, amountCents: invoice.amount_paid, currency: invoice.currency,
    plan: owner.selectedPlan, source: "subscription_invoice", billingReason: invoice.billing_reason,
    stripeInvoiceId: invoice.id, stripeCustomerId: row.providerCustomerId, invoiceNumber: invoice.number,
    stripePaymentIntentId: invoicePaymentIntentId(invoice),
    salonNameSnapshot: owner.salonName, ownerName: owner.name, ownerEmail: owner.email,
    paidAt: new Date((invoice.status_transitions.paid_at ?? invoice.created) * 1000) });
}

export async function reconcileOwnerSubscription(id: string, collect = true) {
  return withOwnerBillingLease(id, (row, stripe) => reconcileLeased(row, stripe, undefined, collect));
}

/** Return true only for main owner subscriptions; all other payment rails retain their handlers. */
export async function handleOwnerBillingEvent(event: Stripe.Event, stripe: Stripe): Promise<boolean> {
  let subId: string | null = null;
  let checkout = false;
  let failure: { invoiceId: string; at?: Date } | undefined;
  if (event.type.startsWith("customer.subscription.")) subId = (event.data.object as Stripe.Subscription).id;
  if (["invoice.payment_failed", "invoice.paid", "invoice.payment_succeeded", "invoice.voided", "invoice.marked_uncollectible", "invoice.payment_action_required", "invoice.finalized"].includes(event.type)) {
    const invoice = event.data.object as Stripe.Invoice;
    subId = ownerInvoiceSubscriptionId(invoice);
    failure = { invoiceId: invoice.id, ...(event.type === "invoice.payment_failed" ? { at: new Date(event.created * 1000) } : {}) };
  }
  if (["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(event.type)) {
    const session = event.data.object as Stripe.Checkout.Session;
    if (session.metadata?.kind !== "nxrent_owner_subscription") return false;
    subId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id ?? null;
    checkout = session.payment_status === "paid" || session.payment_status === "no_payment_required";
  }
  if (!subId) return false;
  const raw = await stripe.subscriptions.retrieve(subId);
  const sub = await ownerContractContext(raw);
  if (!sub) {
    if (!raw.metadata.kind && raw.metadata.ownerId) {
      const owner = await prisma.salonOwner.findUnique({ where: { id: raw.metadata.ownerId }, select: { stripeSubscriptionId: true } });
      if (owner?.stripeSubscriptionId && owner.stripeSubscriptionId !== raw.id) {
        await prisma.ownerWorkspaceAuditLog.create({ data: { ownerId: raw.metadata.ownerId, action: "billing.unclassified_legacy_event", targetType: "StripeSubscription", targetId: raw.id, meta: { eventId: event.id, eventType: event.type } } });
        return true;
      }
    }
    return false;
  }
  if (!checkout && sub.status === "active" && !await prisma.ownerBillingSubscription.findUnique({ where: { providerSubscriptionId: sub.id } })) {
    const reservation = await prisma.ownerBillingCheckout.findUnique({ where: { ownerId: sub.metadata.ownerId } });
    if (reservation?.sessionId) {
      const session = await stripe.checkout.sessions.retrieve(reservation.sessionId);
      const linked = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
      const latest = typeof sub.latest_invoice === "string" ? await stripe.invoices.retrieve(sub.latest_invoice) : sub.latest_invoice;
      checkout = linked === sub.id && latest?.status === "paid";
    }
  }
  const row = await adoptOwnerBillingSubscription(stripe, sub, checkout);
  if (row) {
    await withOwnerBillingLease(row.id, (leased, client) => reconcileLeased(leased, client, failure, false));
    const { flushOwnerBillingNotifications } = await import("@/lib/owner-billing-notifications");
    await flushOwnerBillingNotifications(row.id);
  } else if (failure && ["invoice.paid", "invoice.payment_succeeded"].includes(event.type)) {
    const owner = await prisma.salonOwner.findUnique({ where: { id: sub.metadata.ownerId }, select: { stripeCustomerIdPlatform: true } });
    if (owner) {
      const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
      if (owner.stripeCustomerIdPlatform && owner.stripeCustomerIdPlatform !== customer) throw new Error("Unlinked subscription customer mismatch");
      const invoice = await stripe.invoices.retrieve(failure.invoiceId);
      if (invoice.status === "paid") await recordOwnerInvoicePayment({ ownerId: sub.metadata.ownerId, providerCustomerId: typeof sub.customer === "string" ? sub.customer : sub.customer.id }, invoice, stripe);
    }
  }
  return true;
}

/** Live imports preserve compatibility without a destructive data backfill. */
export async function runOwnerBillingLifecycle() {
  const stripe = await getPlatformStripe({ timeout: 8_000, maxNetworkRetries: 0 });
  if (!stripe) throw new Error("Platform Stripe is not configured");
  const errors: { ownerId: string; error: string }[] = [];
  const legacy = await prisma.salonOwner.findMany({ where: { stripeSubscriptionId: { not: null }, billingSubscriptions: { none: {} }, closureRequestedAt: null }, take: 100 });
  for (const owner of legacy) {
    try { await adoptOwnerBillingSubscription(stripe, await stripe.subscriptions.retrieve(owner.stripeSubscriptionId!)); }
    catch (error) { errors.push({ ownerId: owner.id, error: String(error) }); }
  }
  const recovering = await prisma.ownerBillingSubscription.findMany({ where: { currentOwnerId: { not: null }, owner: { closureRequestedAt: null }, status: { in: ["past_due", "on_hold", "suspended"] } }, orderBy: [{ lastReconciledAt: { sort: "asc", nulls: "first" } }], take: 100 });
  const background = recovering.length < 100 ? await prisma.ownerBillingSubscription.findMany({ where: { currentOwnerId: { not: null }, owner: { closureRequestedAt: null },
    id: { notIn: recovering.map((s) => s.id) }, OR: [{ status: "active" }, { status: "canceled", lastReconciledAt: null }, { status: "canceled", lastReconciledAt: { lt: new Date(Date.now() - 86_400_000) } }],
  }, orderBy: [{ lastReconciledAt: { sort: "asc", nulls: "first" } }], take: 100 - recovering.length }) : [];
  const rows = [...recovering, ...background];
  for (const row of rows) {
    try { await reconcileOwnerSubscription(row.id); }
    catch (error) { errors.push({ ownerId: row.ownerId, error: String(error) }); }
  }
  const { flushOwnerBillingNotifications } = await import("@/lib/owner-billing-notifications");
  await flushOwnerBillingNotifications();
  return { checked: rows.length, imported: legacy.length, errors };
}
