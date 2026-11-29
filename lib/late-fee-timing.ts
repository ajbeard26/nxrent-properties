/** Shared late-fee grace and kick-in timing. Pass a salon time zone to use that calendar. */

import { calendarDaysAfterDueInZone, zonedParts } from "@/lib/zoned-time";

function startOfLocalDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

/** Normalize grace days from API/forms; allows 0 (no grace). */
export function normalizeGracePeriodDays(raw: unknown, fallback = 5): number {
  if (raw === null || raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(30, Math.floor(n)));
}

function ymd(date: Date, timeZone?: string): { year: number; month: number; day: number } {
  if (timeZone) {
    const parts = zonedParts(date, timeZone);
    return { year: parts.year, month: parts.month, day: parts.day };
  }
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() };
}

function addCalendarDays(year: number, month: number, day: number, days: number) {
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() };
}

/** Whole calendar days after the due date (0 on the due date). */
export function calendarDaysAfterDue(
  dueDate: Date,
  now: Date = new Date(),
  timeZone?: string,
): number {
  if (timeZone) return calendarDaysAfterDueInZone(dueDate, now, timeZone);
  const due = startOfLocalDay(dueDate);
  const today = startOfLocalDay(now);
  return Math.floor((today.getTime() - due.getTime()) / 86400000);
}

/**
 * Late-fee / overdue clock. Invoices issued after their due date (recovered
 * catch-ups) start grace from the issue date so the renter is not instantly late.
 */
export function lateFeeClockStart(dueDate: Date, issuedAt?: Date | string | null): Date {
  if (!issuedAt) return dueDate;
  const issued = issuedAt instanceof Date ? issuedAt : new Date(issuedAt);
  if (Number.isNaN(issued.getTime())) return dueDate;
  return issued.getTime() > dueDate.getTime() ? issued : dueDate;
}

/** First local moment a late fee may run (start of due date + grace days). */
export function lateFeeEligibleAt(dueDate: Date, gracePeriodDays: number): Date {
  const eligible = startOfLocalDay(dueDate);
  eligible.setDate(eligible.getDate() + normalizeGracePeriodDays(gracePeriodDays, 0));
  return eligible;
}

export function isLateFeeEligibleNow(
  dueDate: Date,
  gracePeriodDays: number,
  now: Date = new Date(),
  timeZone?: string,
): boolean {
  if (timeZone) {
    return calendarDaysAfterDue(dueDate, now, timeZone) >= normalizeGracePeriodDays(gracePeriodDays, 0);
  }
  return startOfLocalDay(now).getTime() >= lateFeeEligibleAt(dueDate, gracePeriodDays).getTime();
}

/** True when the grace window has ended (fee may apply). */
export function isPastGracePeriod(
  dueDate: Date,
  gracePeriodDays: number,
  now: Date = new Date(),
  timeZone?: string,
): boolean {
  return calendarDaysAfterDue(dueDate, now, timeZone) >= normalizeGracePeriodDays(gracePeriodDays, 0);
}

/** How many late-fee charges should exist by now for a schedule. */
export function expectedLateFeeChargeCount(
  now: Date,
  dueDate: Date,
  gracePeriodDays: number,
  feeSchedule: string,
  timeZone?: string,
): number {
  const grace = normalizeGracePeriodDays(gracePeriodDays, 0);
  const daysAfterDue = calendarDaysAfterDue(dueDate, now, timeZone);
  if (daysAfterDue < grace) return 0;

  if (feeSchedule === "DAILY_UNTIL_PAID") {
    return daysAfterDue - grace + 1;
  }
  if (feeSchedule === "MONTHLY_UNTIL_PAID") {
    const due = ymd(dueDate, timeZone);
    const eligible = addCalendarDays(due.year, due.month, due.day, grace);
    const current = ymd(now, timeZone);
    let months = current.year * 12 + current.month - (eligible.year * 12 + eligible.month);
    if (current.day < eligible.day) months -= 1;
    return Math.max(0, months) + 1;
  }
  return 1;
}
