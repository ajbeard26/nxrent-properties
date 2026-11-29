/** Weekly scheduled billing: which weekday issues the invoice (JS Date#getDay: 0=Sun … 6=Sat). */

const WEEKDAY_LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const DEFAULT_WEEKLY_INVOICE_WEEKDAY = 1; // Monday

export function normalizeWeeklyInvoiceWeekday(raw: number | null | undefined): number {
  if (raw == null || !Number.isFinite(raw)) return DEFAULT_WEEKLY_INVOICE_WEEKDAY;
  const d = Math.floor(raw);
  if (d < 0 || d > 6) return DEFAULT_WEEKLY_INVOICE_WEEKDAY;
  return d;
}

export function weeklyInvoiceWeekdayLabel(weekday: number, short = false): string {
  const w = normalizeWeeklyInvoiceWeekday(weekday);
  return short ? WEEKDAY_SHORT[w]! : WEEKDAY_LABELS[w]!;
}

/** True when `asOf` (local calendar) is the tenant's weekly invoice weekday. */
export function isWeeklyInvoiceDayForTenant(
  billingWeeklyInvoiceWeekday: number | null | undefined,
  asOf: Date,
): boolean {
  return atLocalNoon(asOf).getDay() === normalizeWeeklyInvoiceWeekday(billingWeeklyInvoiceWeekday);
}

/** Net terms 0–90 days (0 = due on invoice date). */
export function normalizeInvoiceDueDays(raw: number | null | undefined, fallback = 7): number {
  if (raw == null || !Number.isFinite(raw)) return fallback;
  const d = Math.floor(raw);
  if (d < 0) return 0;
  if (d > 90) return 90;
  return d;
}

/** Due date = invoice issue date + net terms (local calendar; 0 = same day). */
export function invoiceDueDateFromIssueDate(issueDate: Date, dueDays: number): Date {
  const days = normalizeInvoiceDueDays(dueDays, 0);
  if (days === 0) return atLocalNoon(issueDate);
  return addCalendarDaysLocal(issueDate, days);
}

/** Next scheduled weekly invoice and its due date from net terms. */
export function previewNextWeeklyInvoiceDue(
  weekday: number,
  dueDays: number,
  from: Date = new Date(),
): { invoiceDate: Date; dueDate: Date } {
  const invoiceDate = nextWeekdayOnOrAfter(weekday, from);
  return { invoiceDate, dueDate: invoiceDueDateFromIssueDate(invoiceDate, dueDays) };
}

export function weeklyUsesWorkDayPricing(args: {
  scheduleDayRate: number | null | undefined;
  scheduleRentIsPerDay?: boolean | null;
}): boolean {
  if (args.scheduleRentIsPerDay) return true;
  const rate = args.scheduleDayRate;
  return rate != null && Number.isFinite(Number(rate)) && Number(rate) > 0;
}

/** Flat weekly rent uses `monthlyRent` as the invoice total; otherwise use schedule breakdown. */
export function resolveWeeklyInvoiceAmount(args: {
  monthlyRent: number;
  scheduleDayRate: number | null | undefined;
  scheduleRentIsPerDay?: boolean | null;
  breakdownTenantOwes: number;
}): number {
  if (weeklyUsesWorkDayPricing(args)) {
    return Math.round(Math.max(0, args.breakdownTenantOwes) * 100) / 100;
  }
  return Math.round(Math.max(0, Number(args.monthlyRent) || 0) * 100) / 100;
}

function atLocalNoon(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0, 0);
}

/** Invoice issue date within a billing period (first matching weekday in [from, to]). */
function weeklyInvoiceIssueDateInRange(
  from: Date,
  to: Date,
  weekday: number,
): Date {
  const target = normalizeWeeklyInvoiceWeekday(weekday);
  const cursor = atLocalNoon(from);
  const endMs = atLocalNoon(to).getTime();
  while (cursor.getTime() <= endMs) {
    if (cursor.getDay() === target) return new Date(cursor);
    cursor.setDate(cursor.getDate() + 1);
  }
  return nextWeekdayOnOrAfter(target, from);
}

/** Issue + due dates for a weekly tenant on a given run day (cron or manual). */
function resolveWeeklyInvoiceSchedule(
  weekday: number,
  dueDays: number,
  asOf: Date = new Date(),
): { issueDate: Date; dueDate: Date } {
  const issueDate = atLocalNoon(asOf);
  return { issueDate, dueDate: invoiceDueDateFromIssueDate(issueDate, dueDays) };
}

/** Due date for auto/manual invoices from tenant billing settings and issue context. */
export function resolveTenantInvoiceDueDate(args: {
  scheduleBillingEnabled: boolean;
  billingCadence: string;
  billingWeeklyInvoiceWeekday?: number | null;
  defaultInvoiceDueDays?: number | null;
  asOf?: Date;
  periodFrom?: Date;
  periodTo?: Date;
}): Date {
  const dueDays = normalizeInvoiceDueDays(args.defaultInvoiceDueDays);
  const cadence = String(args.billingCadence || "").toUpperCase();
  const asOf = args.asOf ?? new Date();

  if (args.scheduleBillingEnabled && cadence === "WEEKLY") {
    const weekday = normalizeWeeklyInvoiceWeekday(args.billingWeeklyInvoiceWeekday);
    const issueDate =
      args.periodFrom != null && args.periodTo != null
        ? weeklyInvoiceIssueDateInRange(args.periodFrom, args.periodTo, weekday)
        : resolveWeeklyInvoiceSchedule(weekday, dueDays, asOf).issueDate;
    return invoiceDueDateFromIssueDate(issueDate, dueDays);
  }

  return invoiceDueDateFromIssueDate(atLocalNoon(asOf), dueDays);
}

/** Pre-due reminder date from Automations (N calendar days before due). */
export function previewPreDueReminderDate(dueDate: Date, daysBeforeDue: number): Date | null {
  const days = Math.floor(daysBeforeDue);
  if (!Number.isFinite(days) || days < 1) return null;
  return addCalendarDaysLocal(dueDate, -days);
}

/** Next calendar date (local) on or after `from` that matches `weekday` (0=Sun … 6=Sat). */
function nextWeekdayOnOrAfter(weekday: number, from: Date = new Date()): Date {
  const target = normalizeWeeklyInvoiceWeekday(weekday);
  const base = atLocalNoon(from);
  let delta = target - base.getDay();
  if (delta < 0) delta += 7;
  const next = new Date(base);
  next.setDate(base.getDate() + delta);
  return next;
}

export function addCalendarDaysLocal(d: Date, days: number): Date {
  const next = atLocalNoon(d);
  next.setDate(next.getDate() + days);
  return next;
}

/** Next N invoice issue dates for a weekly rhythm. */
export function upcomingWeeklyInvoiceDates(weekday: number, count: number, from: Date = new Date()): Date[] {
  const n = Math.max(1, Math.min(6, Math.floor(count)));
  const out: Date[] = [];
  let cursor = nextWeekdayOnOrAfter(weekday, from);
  for (let i = 0; i < n; i++) {
    out.push(new Date(cursor));
    cursor = addCalendarDaysLocal(cursor, 7);
  }
  return out;
}
