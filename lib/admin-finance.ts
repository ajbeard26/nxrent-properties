import {
  resolveDirectoryStandingDisplay,
  type DirectoryStandingOwner,
} from "@/lib/admin-directory-standing";
import { computeOwnerRenewalAmountUsd } from "@/lib/owner-subscription-renewal-amount";

export const ADMIN_FINANCE_OWNER_SELECT = {
  id: true,
  paymentMode: true,
  workspaceStanding: true,
  workspaceStandingNote: true,
  workspaceStandingSetAt: true,
  closureRequestedAt: true,
  stripeSubscriptionStatus: true,
  stripeSubscriptionId: true,
  stripeCurrentPeriodEnd: true,
  createdAt: true,
  ownerSubscriptionNextChargeAt: true,
  referralCreditBalanceMonths: true,
  referralCreditBalanceDays: true,
  selectedPlan: true,
  foundingDiscountApplied: true,
  foundingDiscountPercent: true,
  referralDiscountAmount: true,
} as const;

export type AdminFinanceOwner = DirectoryStandingOwner & {
  id: string;
  createdAt: Date;
  ownerSubscriptionNextChargeAt?: Date | null;
  paymentMode?: string | null;
  selectedPlan: unknown;
  foundingDiscountApplied: boolean;
  foundingDiscountPercent: number;
  referralDiscountAmount: number;
  referralCreditBalanceMonths: number;
};

/** Open = still a workspace. Closed = close scheduled. Inactive = suspended / no plan. */
export type FinanceSalonStatus = "open" | "closing" | "inactive";

export type FinanceTaxScope = "open" | "all";

export function parseFinanceTaxScope(raw: string | null): FinanceTaxScope {
  return raw === "all" ? "all" : "open";
}

export function classifyFinanceSalonStatus(
  owner: DirectoryStandingOwner | null | undefined,
  now: Date = new Date(),
): FinanceSalonStatus {
  if (!owner) return "inactive";
  if (owner.closureRequestedAt) return "closing";
  const display = resolveDirectoryStandingDisplay(owner, now);
  if (display === "ACTIVE" || display === "PAYMENT_REQUIRED") return "open";
  return "inactive";
}

export type FinanceMoneyBucket = {
  gross: number;
  refunds: number;
  stripeFees: number;
  net: number;
  count: number;
};

function emptyFinanceBucket(): FinanceMoneyBucket {
  return { gross: 0, refunds: 0, stripeFees: 0, net: 0, count: 0 };
}

function estimatePaymentStripeFee(amount: number, method: string): number {
  const amt = Math.max(0, Number(amount || 0));
  if (method === "CARD") return amt * 0.029 + 0.3;
  if (method === "ACH") return Math.min(5, amt * 0.008);
  return 0;
}

export type FinancePaymentLike = {
  amount: number;
  method: string;
  createdAt: Date;
  status: FinanceSalonStatus;
};

function addPaymentToBucket(bucket: FinanceMoneyBucket, payment: FinancePaymentLike) {
  bucket.count += 1;
  if (payment.amount >= 0) {
    bucket.gross += payment.amount;
    bucket.stripeFees += estimatePaymentStripeFee(payment.amount, payment.method);
  } else {
    bucket.refunds += Math.abs(payment.amount);
  }
  bucket.net = bucket.gross - bucket.refunds;
}

export function summarizeFinancePayments(
  payments: FinancePaymentLike[],
  filter?: (payment: FinancePaymentLike) => boolean,
): Record<FinanceSalonStatus | "all", FinanceMoneyBucket> {
  const out: Record<FinanceSalonStatus | "all", FinanceMoneyBucket> = {
    open: emptyFinanceBucket(),
    closing: emptyFinanceBucket(),
    inactive: emptyFinanceBucket(),
    all: emptyFinanceBucket(),
  };
  for (const payment of payments) {
    if (filter && !filter(payment)) continue;
    addPaymentToBucket(out[payment.status], payment);
    addPaymentToBucket(out.all, payment);
  }
  return out;
}

export function taxCollectionsForScope(
  buckets: Record<FinanceSalonStatus | "all", FinanceMoneyBucket>,
  scope: FinanceTaxScope,
): FinanceMoneyBucket {
  if (scope === "all") return buckets.all;
  return buckets.open;
}

export function financeInWindow(createdAt: Date, start: Date, end: Date) {
  return createdAt >= start && createdAt < end;
}

type SalonRosterCounts = {
  open: number;
  closing: number;
  inactive: number;
  nxrentPlanMrr: number;
};

export function summarizeSalonRoster(owners: AdminFinanceOwner[], now: Date = new Date()): SalonRosterCounts {
  const counts: SalonRosterCounts = { open: 0, closing: 0, inactive: 0, nxrentPlanMrr: 0 };
  for (const owner of owners) {
    const status = classifyFinanceSalonStatus(owner, now);
    counts[status] += 1;
    if (status === "open" && ownerHasNxrentPlan(owner)) {
      counts.nxrentPlanMrr += computeOwnerRenewalAmountUsd(owner, now);
    }
  }
  return counts;
}

function ownerHasNxrentPlan(owner: Pick<AdminFinanceOwner, "selectedPlan">): boolean {
  const plan = owner.selectedPlan;
  return plan === "SOLO" || plan === "GROWTH" || plan === "SCALE";
}

function monthStartsInWindow(start: Date, end: Date): Date[] {
  const months: Date[] = [];
  const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
  while (cursor < end) {
    months.push(new Date(cursor));
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return months;
}

/**
 * NXRENT SaaS charges (Starter / Growth / Scale after discounts), not booth rent.
 * One row per owner per billable month in the window. Trial and credit months are $0.
 */
export function accrueNxrentPlanCharges(
  owners: AdminFinanceOwner[],
  windowStart: Date,
  windowEnd: Date,
  now: Date = new Date(),
): FinancePaymentLike[] {
  const charges: FinancePaymentLike[] = [];
  for (const monthStart of monthStartsInWindow(windowStart, windowEnd)) {
    const monthEnd = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 1);
    const asOf = new Date(Math.min(monthEnd.getTime() - 1, now.getTime()));
    if (asOf < monthStart) continue;
    for (const owner of owners) {
      if (!ownerHasNxrentPlan(owner)) continue;
      if (owner.createdAt >= monthEnd) continue;
      const amount = computeOwnerRenewalAmountUsd(owner, asOf);
      if (amount <= 0) continue;
      charges.push({
        amount,
        method: "CARD",
        createdAt: monthStart,
        status: classifyFinanceSalonStatus(owner, asOf),
      });
    }
  }
  return charges;
}
