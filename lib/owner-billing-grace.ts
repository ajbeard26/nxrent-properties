import { addBillingDays } from "@/lib/owner-subscription-next-charge";

/** Subscription due date plus banked day credits (hold / overdue checks). */
export function ownerBillingDueWithGraceDays(dueAt: Date, graceDays: number): Date {
  if (!Number.isFinite(graceDays) || graceDays <= 0) return dueAt;
  return addBillingDays(dueAt, Math.floor(graceDays));
}
