/** Legacy note — kept for matching existing rows during migration. */
export const AUTO_BILLING_SUSPEND_NOTE =
  "Trial ended with no active paid subscription or free credit coverage. Workspace is suspended until billing is current.";

export const AUTO_BILLING_HOLD_NOTE_LEGACY =
  "Trial ended with no active paid subscription or free credit coverage. Workspace is on billing hold until payment is current.";

/** Current auto-billing hold note (PAYMENT_REQUIRED, not SUSPENDED). */
export const AUTO_BILLING_HOLD_NOTE =
  "NXRENT plan billing is past due. Pay the plan to restore this workspace.";

export const OVERDUE_SUBSCRIPTION_HOLD_NOTE_LEGACY =
  "Workspace placed on billing hold: subscription payment not received by due date.";

export const OVERDUE_SUBSCRIPTION_HOLD_NOTE =
  "NXRENT plan payment was not received by the due date.";

export const STRIPE_PAYMENT_FAILED_HOLD_NOTE_LEGACY =
  "Workspace placed on billing hold: subscription payment failed.";

export const STRIPE_PAYMENT_FAILED_HOLD_NOTE =
  "NXRENT plan payment failed. Update the card to restore this workspace.";

export const STRIPE_CANCELED_HOLD_NOTE_LEGACY =
  "Workspace placed on billing hold: subscription was canceled in Stripe.";

export const STRIPE_CANCELED_HOLD_NOTE =
  "The NXRENT plan was canceled. Subscribe again to restore this workspace.";

const AUTO_BILLING_HOLD_NOTES = new Set([
  AUTO_BILLING_SUSPEND_NOTE,
  AUTO_BILLING_HOLD_NOTE,
  AUTO_BILLING_HOLD_NOTE_LEGACY,
]);

const AUTO_PAYMENT_HOLD_NOTES = new Set([
  AUTO_BILLING_HOLD_NOTE,
  AUTO_BILLING_HOLD_NOTE_LEGACY,
  AUTO_BILLING_SUSPEND_NOTE,
  OVERDUE_SUBSCRIPTION_HOLD_NOTE,
  OVERDUE_SUBSCRIPTION_HOLD_NOTE_LEGACY,
  STRIPE_PAYMENT_FAILED_HOLD_NOTE,
  STRIPE_PAYMENT_FAILED_HOLD_NOTE_LEGACY,
  STRIPE_CANCELED_HOLD_NOTE,
  STRIPE_CANCELED_HOLD_NOTE_LEGACY,
  "Workspace automatically suspended after 24 hours on billing hold with no payment received.",
]);

export function isAutoBillingHoldNote(note: string | null | undefined): boolean {
  const normalized = note?.trim();
  if (!normalized) return false;
  return AUTO_BILLING_HOLD_NOTES.has(normalized);
}

export function isAutoEscalationSuspendNote(note: string | null | undefined): boolean {
  const normalized = note?.trim();
  if (!normalized) return false;
  return (
    normalized.startsWith("Workspace automatically suspended after") &&
    normalized.includes("billing hold")
  );
}

/** Automated PAYMENT_REQUIRED rows the hold→suspend cron may escalate. */
export function isAutoEscalatablePaymentHold(
  standing: string,
  note: string | null | undefined,
): boolean {
  if (standing !== "PAYMENT_REQUIRED") return false;
  const normalized = note?.trim();
  if (!normalized) return false;
  if (isAutoEscalationSuspendNote(normalized)) return false;
  return AUTO_PAYMENT_HOLD_NOTES.has(normalized);
}

/** True when a stored note means billing — not a staff/policy suspend. */
export function isAutomatedBillingStandingNote(note: string | null | undefined): boolean {
  const normalized = note?.trim();
  if (!normalized) return false;
  if (isAutoEscalationSuspendNote(normalized)) return true;
  return AUTO_PAYMENT_HOLD_NOTES.has(normalized);
}

/** Standing lifted when Stripe subscription invoice clears after an automated hold/suspend. */
export function isRestorableAutoPaymentStanding(
  standing: string,
  note: string | null | undefined,
): boolean {
  if (standing === "PAYMENT_REQUIRED" || standing === "SUSPENDED") {
    return isAutomatedBillingStandingNote(note);
  }
  return false;
}
