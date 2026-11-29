export const OWNER_BILLING_HOUR = 60 * 60 * 1000;
export const OWNER_BILLING_DAY = 24 * OWNER_BILLING_HOUR;
export const OWNER_BILLING_STATUSES = ["active", "past_due", "on_hold", "suspended", "canceled"] as const;
export type OwnerBillingStatus = typeof OWNER_BILLING_STATUSES[number];

/** Reactivation deliberately omits trial_end and billing_cycle_anchor. Stripe
 * starts a new period at purchase; never reuse an old workspace anniversary. */
export function ownerCheckoutTiming(input: { canceled: boolean; withinTrial: boolean; trialEnd: Date }): { trial_end?: number } {
  return !input.canceled && input.withinTrial ? { trial_end: Math.floor(input.trialEnd.getTime() / 1000) } : {};
}

export function ownerProviderPeriod(item: { current_period_start: number; current_period_end: number } | undefined) {
  return { billingPeriodStart: item ? new Date(item.current_period_start * 1000) : null,
    billingPeriodEnd: item ? new Date(item.current_period_end * 1000) : null };
}

export function ownerContractAdoptionMode(input: { checkoutConfirmed: boolean; storedProviderId: string | null; incomingId: string; providerStatus: string }): "current" | "historical" | "ignore" {
  if (input.checkoutConfirmed || input.storedProviderId === input.incomingId) return "current";
  return ["canceled", "incomplete_expired"].includes(input.providerStatus) ? "historical" : "ignore";
}

export function ownerRecoveryDeadlines(failedAt: Date) {
  return {
    nextRetryAt: new Date(failedAt.getTime() + 12 * OWNER_BILLING_HOUR),
    holdAt: new Date(failedAt.getTime() + 12 * OWNER_BILLING_HOUR),
    suspendAt: new Date(failedAt.getTime() + 5 * OWNER_BILLING_DAY),
    cancelAt: new Date(failedAt.getTime() + 14 * OWNER_BILLING_DAY),
  };
}

export function ownerRecoveryStatus(input: {
  failedAt: Date | null; canceled: boolean; retryFailed: boolean;
}, now: Date): OwnerBillingStatus {
  if (input.canceled) return "canceled";
  if (!input.failedAt) return "active";
  const deadlines = ownerRecoveryDeadlines(input.failedAt);
  if (now >= deadlines.cancelAt) return "canceled";
  if (now >= deadlines.suspendAt) return "suspended";
  if (now >= deadlines.holdAt && input.retryFailed) return "on_hold";
  return "past_due";
}

export function ownerInvoiceSubscriptionId(invoice: {
  parent?: { subscription_details?: { subscription?: string | { id: string } | null } | null } | null;
}): string | null {
  const value = invoice.parent?.subscription_details?.subscription;
  if (value) return typeof value === "string" ? value : value.id;
  const legacy = (invoice as { subscription?: string | { id: string } | null }).subscription;
  return typeof legacy === "string" ? legacy : legacy?.id ?? null;
}

/** Only a confirmed, paid invoice on a live contract can grant access. */
export function canRestoreOwnerSubscription(input: {
  canceledAt: Date | null; providerStatus: string; unpaidInvoices: number; paidInvoice: boolean;
}): boolean {
  return !input.canceledAt && input.providerStatus === "active" &&
    input.unpaidInvoices === 0 && input.paidInvoice;
}

/** Compatibility for an automated legacy immediate hold: the new past-due
 * grace permits access, but cannot clear a staff suspension or unknown debt. */
export function mayGrantOwnerBillingGrace(input: { status: string; failedAt: Date | null; automatedStanding: boolean }) {
  return input.status === "past_due" && !!input.failedAt && input.automatedStanding;
}

/** Delayed SMTP recovery must not send obsolete payment/closure instructions. */
export function ownerBillingNotificationRelevant(kind: string, status: string, deadlines: { suspendAt: Date | null; cancelAt: Date | null }, now: Date): boolean {
  if (kind === "activated" || kind === "recovered") return status === "active";
  if (kind === "payment_failed") return status === "past_due";
  if (kind === "on_hold" || kind === "suspended" || kind === "canceled") return kind === status;
  if (kind === "suspension_soon") return ["past_due", "on_hold"].includes(status) && !!deadlines.suspendAt && now < deadlines.suspendAt;
  if (kind === "cancellation_soon") return ["past_due", "on_hold", "suspended"].includes(status) && !!deadlines.cancelAt && now < deadlines.cancelAt;
  return kind === "cancel_scheduled" && status !== "canceled";
}

/** Unknown outcomes must be reconciled, never retried with a new key. */
export function recoveryRetryDecision(input: {
  now: Date; retryAt: Date; invoiceStatus: string; startedAt: Date | null;
  completedAt: Date | null; attemptsBefore: number | null; providerAttempts: number;
}): "wait" | "pay" | "reconcile" | "failed" | "paid" {
  if (input.invoiceStatus === "paid") return "paid";
  if (input.invoiceStatus !== "open" || input.now < input.retryAt) return "wait";
  if (input.completedAt) return "failed";
  if (!input.startedAt) return "pay";
  // A confirmed increase means the collection attempt finished unsuccessfully.
  if (input.attemptsBefore !== null && input.providerAttempts > input.attemptsBefore) return "failed";
  // Stripe retains idempotency results for at least 24h. Reuse the original
  // key within 23h only; never create another attempt after that window.
  return input.now.getTime() - input.startedAt.getTime() < 23 * OWNER_BILLING_HOUR ? "pay" : "reconcile";
}
