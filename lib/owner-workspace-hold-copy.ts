import {
  AUTO_BILLING_HOLD_NOTE,
  AUTO_BILLING_HOLD_NOTE_LEGACY,
  AUTO_BILLING_SUSPEND_NOTE,
  OVERDUE_SUBSCRIPTION_HOLD_NOTE,
  OVERDUE_SUBSCRIPTION_HOLD_NOTE_LEGACY,
  STRIPE_CANCELED_HOLD_NOTE,
  STRIPE_CANCELED_HOLD_NOTE_LEGACY,
  STRIPE_PAYMENT_FAILED_HOLD_NOTE,
  STRIPE_PAYMENT_FAILED_HOLD_NOTE_LEGACY,
  isAutoEscalationSuspendNote,
  isAutomatedBillingStandingNote,
} from "@/lib/owner-billing-standing-constants";

export type OwnerAccessGateKind = "payment-hold" | "billing-suspend" | "staff-suspend";

const NOTE_PLAIN: Record<string, string> = {
  [AUTO_BILLING_HOLD_NOTE]:
    "Your NXRENT plan is past due. Add a card to keep this workspace open.",
  [AUTO_BILLING_HOLD_NOTE_LEGACY]:
    "Your NXRENT plan trial ended and there is no card on file. Pay the plan to restore the workspace.",
  [AUTO_BILLING_SUSPEND_NOTE]:
    "Your NXRENT plan trial ended and the workspace was paused. Pay the plan to restore it.",
  [OVERDUE_SUBSCRIPTION_HOLD_NOTE]:
    "Your NXRENT plan payment did not arrive by the due date.",
  [OVERDUE_SUBSCRIPTION_HOLD_NOTE_LEGACY]:
    "Your NXRENT plan payment did not arrive by the due date.",
  [STRIPE_PAYMENT_FAILED_HOLD_NOTE]:
    "The card on file for your NXRENT plan was declined. Pay again with an updated card.",
  [STRIPE_PAYMENT_FAILED_HOLD_NOTE_LEGACY]:
    "The card on file for your NXRENT plan was declined. Pay again with an updated card.",
  [STRIPE_CANCELED_HOLD_NOTE]:
    "The NXRENT plan subscription was canceled. Start it again to restore the workspace.",
  [STRIPE_CANCELED_HOLD_NOTE_LEGACY]:
    "The NXRENT plan subscription was canceled. Start it again to restore the workspace.",
};

export function resolveOwnerAccessGateKind(
  standing: string | null | undefined,
  note: string | null | undefined,
): OwnerAccessGateKind | null {
  if (standing === "PAYMENT_REQUIRED") return "payment-hold";
  if (standing === "SUSPENDED") {
    return note?.startsWith("NXRENT subscription payment recovery:") || isAutomatedBillingStandingNote(note) ? "billing-suspend" : "staff-suspend";
  }
  return null;
}

/** Owner-facing sentence. Drops internal/admin note phrasing. */
export function ownerStandingNoteForDisplay(note: string | null | undefined): string | null {
  const raw = note?.trim();
  if (!raw) return null;
  if (NOTE_PLAIN[raw]) return NOTE_PLAIN[raw];
  if (isAutoEscalationSuspendNote(raw)) {
    return "The NXRENT plan stayed unpaid after the payment hold, so the workspace is paused. Pay to restore it.";
  }
  return raw;
}

export function ownerAccessGateCopy(kind: OwnerAccessGateKind): {
  badge: string;
  title: string;
  lede: string;
  payHint: string | null;
  primaryLabel: string;
  restoreStep: string;
} {
  if (kind === "payment-hold") {
    return {
      badge: "Payment hold",
      title: "Pay your NXRENT plan",
      lede: "The salon software bill is outstanding. Renters cannot use their portal until this is current.",
      payHint:
        "Your renewal follows Stripe's actual billing period. Enter payment details securely with Stripe.",
      primaryLabel: "Pay NXRENT plan",
      restoreStep: "After Stripe confirms, this page sends you back to Overview. Renters come back online with you.",
    };
  }
  if (kind === "billing-suspend") {
    return {
      badge: "Paused",
      title: "Workspace paused for billing",
      lede: "The NXRENT plan stayed unpaid after the payment hold, so the workspace is paused.",
      payHint:
        "Your renewal follows Stripe's actual billing period. Enter payment details securely with Stripe.",
      primaryLabel: "Pay NXRENT plan",
      restoreStep: "Payment lifts the pause automatically. You do not need to email support unless Stripe still fails.",
    };
  }
  return {
    badge: "Suspended",
    title: "Workspace suspended",
    lede: "NXRENT paused this workspace. Most owner tools and renter portals stay closed until staff restores it.",
    payHint: null,
    primaryLabel: "Contact support",
    restoreStep: "Open a ticket and we'll tell you what's next. This page comes back to Overview when the workspace is active again.",
  };
}

export function tenantPortalHoldCopy(standing: string): { title: string; lede: string; body: string } {
  if (standing === "PAYMENT_REQUIRED") {
    return {
      title: "Portal paused",
      lede: "Salon billing hold",
      body: "Online rent pay is paused while the salon updates their NXRENT plan. If you need to pay another way, contact the salon.",
    };
  }
  return {
    title: "Portal unavailable",
    lede: "Workspace suspended",
    body: "This salon's NXRENT workspace is paused. The portal will reopen when the salon is restored.",
  };
}
