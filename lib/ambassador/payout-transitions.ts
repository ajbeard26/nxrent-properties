import type { AmbassadorPayoutStatus } from "@/generated/prisma/client";

/** Allowed status transitions for ambassador payouts. */
export const AMBASSADOR_PAYOUT_TRANSITIONS: Record<AmbassadorPayoutStatus, AmbassadorPayoutStatus[]> = {
  PENDING_ELIGIBILITY: ["ELIGIBLE", "CANCELLED"],
  ELIGIBLE: ["AWAITING_APPROVAL", "CANCELLED"],
  AWAITING_APPROVAL: ["APPROVED", "CANCELLED"],
  APPROVED: ["PROCESSING", "CANCELLED"],
  PROCESSING: ["ACH_INITIATED", "CHECK_ISSUED", "FAILED", "CANCELLED"],
  ACH_INITIATED: ["PAID", "FAILED", "RETURNED"],
  CHECK_ISSUED: ["CHECK_MAILED", "VOIDED", "FAILED"],
  CHECK_MAILED: ["PAID", "RETURNED", "VOIDED", "FAILED"],
  PAID: [],
  FAILED: ["AWAITING_APPROVAL", "CANCELLED"],
  RETURNED: ["AWAITING_APPROVAL", "CANCELLED"],
  VOIDED: ["AWAITING_APPROVAL", "CANCELLED"],
  CANCELLED: [],
};

export function canTransitionAmbassadorPayout(
  from: AmbassadorPayoutStatus,
  to: AmbassadorPayoutStatus,
): boolean {
  return AMBASSADOR_PAYOUT_TRANSITIONS[from]?.includes(to) ?? false;
}

export function ambassadorPayoutStatusLabel(status: AmbassadorPayoutStatus): string {
  const labels: Record<AmbassadorPayoutStatus, string> = {
    PENDING_ELIGIBILITY: "Pending eligibility",
    ELIGIBLE: "Eligible for payout",
    AWAITING_APPROVAL: "Awaiting approval",
    APPROVED: "Approved",
    PROCESSING: "Processing",
    ACH_INITIATED: "ACH initiated",
    CHECK_ISSUED: "Check issued",
    CHECK_MAILED: "Check mailed",
    PAID: "Paid",
    FAILED: "Failed",
    RETURNED: "Returned",
    VOIDED: "Voided",
    CANCELLED: "Cancelled",
  };
  return labels[status] || status;
}
