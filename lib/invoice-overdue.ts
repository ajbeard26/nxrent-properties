import {
  calendarDaysAfterDue,
  isPastGracePeriod,
  lateFeeClockStart,
  lateFeeEligibleAt,
  normalizeGracePeriodDays,
} from "@/lib/late-fee-timing";

/** Default grace when an owner has no saved late-fee policy row yet. */
export const DEFAULT_INVOICE_GRACE_PERIOD_DAYS = 5;

export function resolveOwnerInvoiceGracePeriodDays(
  policy: { gracePeriodDays?: unknown } | null | undefined,
): number {
  return normalizeGracePeriodDays(
    policy?.gracePeriodDays,
    DEFAULT_INVOICE_GRACE_PERIOD_DAYS,
  );
}

/**
 * Unpaid invoice whose due date has already passed.
 * Used for owner/renter status labels. Late fees still wait for grace.
 */
export function invoiceIsPastDueByDueDate(
  status: string | null | undefined,
  dueDate: Date | string | null | undefined,
  now: Date = new Date(),
): boolean {
  const raw = String(status || "").toUpperCase();
  if (raw === "PAID" || raw === "VOID" || raw === "CANCELED" || raw === "CANCELLED") {
    return false;
  }
  if (dueDate) {
    const due = new Date(dueDate);
    if (!Number.isNaN(due.getTime()) && due.getTime() < now.getTime()) return true;
  }
  return raw === "OVERDUE";
}

/** Whether an open invoice should be treated as overdue (after owner grace). */
export function invoiceIsPastDueForOverdue(
  status: string | null | undefined,
  dueDate: Date | string | null | undefined,
  gracePeriodDays: number,
  now: Date = new Date(),
  timeZone?: string,
  issuedAt?: Date | string | null,
): boolean {
  const raw = String(status || "").toUpperCase();
  if (raw === "PAID" || raw === "VOID" || raw === "CANCELED" || raw === "CANCELLED") {
    return false;
  }
  if (!dueDate) return raw === "OVERDUE";
  return isPastGracePeriod(
    lateFeeClockStart(new Date(dueDate), issuedAt),
    gracePeriodDays,
    now,
    timeZone,
  );
}

/** Whole calendar days since the grace window ended (0 while still in grace). */
export function invoiceDaysOverdueAfterGrace(
  dueDate: Date | string | null | undefined,
  gracePeriodDays: number,
  now: Date = new Date(),
): number {
  if (!dueDate) return 0;
  const due = new Date(dueDate);
  if (!isPastGracePeriod(due, gracePeriodDays, now)) return 0;
  return calendarDaysAfterDue(lateFeeEligibleAt(due, gracePeriodDays), now);
}

/** Whole calendar days after the due date (ignores grace). */
export function invoiceDaysPastDue(
  dueDate: Date | string | null | undefined,
  now: Date = new Date(),
): number {
  if (!dueDate) return 0;
  return Math.max(0, calendarDaysAfterDue(new Date(dueDate), now));
}
