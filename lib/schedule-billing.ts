/**
 * Schedule-based booth billing: recurring weekday mask and/or explicit picked dates,
 * credits per day, and period keys for daily / weekly / monthly / custom invoices.
 *
 * getDay(): 0 = Sunday … 6 = Saturday. Bit = 1 << getDay().
 * Mon–Fri = 62.
 */
export const DEFAULT_WORKDAY_MASK_MON_FRI = 62;

export type ScheduleWorkMode = "PATTERN" | "PICKED";

export function effectiveWorkdayMask(mask: number): number {
  if (!Number.isFinite(mask) || mask <= 0) return DEFAULT_WORKDAY_MASK_MON_FRI;
  return Math.min(127, Math.max(1, Math.floor(mask)));
}

const WD_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function dateKeyFromDate(d: Date): string {
  const y = d.getFullYear();
  const mo = d.getMonth() + 1;
  const day = d.getDate();
  return `${y}-${String(mo).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * YYYY-MM-DD from UTC calendar fields. Use for Prisma `@db.Date` (stored UTC midnight) so keys match
 * API strings and DELETE/upsert — avoids local-TZ shifting (e.g. 2026-04-01Z → Mar 31 in US).
 */
export function dateKeyUtcFromDate(d: Date): string {
  const y = d.getUTCFullYear();
  const mo = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  return `${y}-${String(mo).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function ymdParts(y: number, mo: number, day: number): string {
  return `${y}-${String(mo).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Inclusive start/end as local calendar dates at noon (avoid DST edge). */
function startOfLocalDay(y: number, month: number, day: number): Date {
  return new Date(y, month - 1, day, 12, 0, 0, 0);
}

function endOfLocalDay(y: number, month: number, day: number): Date {
  return new Date(y, month - 1, day, 12, 0, 0, 0);
}

/** Iterate each calendar day from..to inclusive; local time. */
function eachDateKeyInRange(from: Date, to: Date): string[] {
  const keys: string[] = [];
  const cur = new Date(from.getFullYear(), from.getMonth(), from.getDate(), 12, 0, 0, 0);
  const end = new Date(to.getFullYear(), to.getMonth(), to.getDate(), 12, 0, 0, 0);
  while (cur.getTime() <= end.getTime()) {
    keys.push(dateKeyFromDate(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return keys;
}

function countPatternWorkdaysInMonth(year: number, month: number, mask: number): number {
  const m = effectiveWorkdayMask(mask);
  const last = new Date(year, month, 0).getDate();
  let n = 0;
  for (let d = 1; d <= last; d++) {
    const dt = new Date(year, month - 1, d, 12, 0, 0, 0);
    const bit = 1 << dt.getDay();
    if ((m & bit) !== 0) n++;
  }
  return n;
}

function countPickedInMonth(year: number, month: number, picked: Set<string>): number {
  const prefix = `${year}-${String(month).padStart(2, "0")}-`;
  let n = 0;
  for (const k of picked) {
    if (k.startsWith(prefix)) n++;
  }
  return n;
}

export type ScheduleDayRow = {
  dateKey: string;
  weekdayLabel: string;
  dayNum: number;
  isWorkday: boolean;
  credited: boolean;
  creditNote: string | null;
  isPicked?: boolean;
};

export function listScheduleDaysInMonth(
  year: number,
  month: number,
  workMode: ScheduleWorkMode,
  mask: number,
  pickedSet: Set<string>,
  creditDates: Map<string, { note: string | null }>,
): ScheduleDayRow[] {
  const m = effectiveWorkdayMask(mask);
  const last = new Date(year, month, 0).getDate();
  const rows: ScheduleDayRow[] = [];
  for (let d = 1; d <= last; d++) {
    const dt = new Date(year, month - 1, d, 12, 0, 0, 0);
    const wd = dt.getDay();
    const dateKey = ymdParts(year, month, d);
    const bit = 1 << wd;
    const isPicked = pickedSet.has(dateKey);
    const isWorkday = workMode === "PICKED" ? isPicked : (m & bit) !== 0;
    const c = creditDates.get(dateKey);
    rows.push({
      dateKey,
      weekdayLabel: WD_LABELS[wd],
      dayNum: d,
      isWorkday,
      credited: Boolean(c),
      creditNote: c?.note ?? null,
      isPicked,
    });
  }
  return rows;
}

export type ScheduleRangeBreakdown = {
  scheduledDays: number;
  creditedDays: number;
  billableDays: number;
  dayRate: number;
  scheduledOwed: number;
  creditValue: number;
  tenantOwes: number;
  /** Workday date keys inside [from,to] */
  workDateKeys: string[];
};

export function computeScheduleRangeBreakdown(args: {
  from: Date;
  to: Date;
  workMode: ScheduleWorkMode;
  workdayMask: number;
  pickedDateKeys: Set<string>;
  monthlyRent: number;
  scheduleDayRate: number | null;
  /** When true, `monthlyRent` is $ per booth day; when false, it is one monthly total split across scheduled days in the month. */
  scheduleRentIsPerDay?: boolean;
  creditDates: Map<string, { note: string | null }>;
  /** Calendar month used to derive implicit day rate (month of `from`). */
  rateYear: number;
  rateMonth: number;
}): ScheduleRangeBreakdown {
  const { from, to, workMode, creditDates, rateYear, rateMonth } = args;
  const monthlyRent = Number(args.monthlyRent) || 0;
  const scheduleDayRate =
    args.scheduleDayRate != null && args.scheduleDayRate !== undefined
      ? Number(args.scheduleDayRate)
      : null;
  const rentIsPerDay = Boolean(args.scheduleRentIsPerDay);
  const mask = effectiveWorkdayMask(args.workdayMask);
  const keys = eachDateKeyInRange(from, to);
  const workDateKeys: string[] = [];

  for (const dateKey of keys) {
    const [ys, ms, ds] = dateKey.split("-").map(Number);
    const dt = new Date(ys, ms - 1, ds, 12, 0, 0, 0);
    const wd = dt.getDay();
    let isWork = false;
    if (workMode === "PICKED") {
      isWork = args.pickedDateKeys.has(dateKey);
    } else {
      isWork = (mask & (1 << wd)) !== 0;
    }
    if (isWork) workDateKeys.push(dateKey);
  }

  const scheduledDays = workDateKeys.length;
  let creditedDays = 0;
  for (const k of workDateKeys) {
    if (creditDates.has(k)) creditedDays++;
  }
  const billableDays = Math.max(0, scheduledDays - creditedDays);

  let denom = 0;
  if (workMode === "PICKED") {
    denom = countPickedInMonth(rateYear, rateMonth, args.pickedDateKeys);
  } else {
    denom = countPatternWorkdaysInMonth(rateYear, rateMonth, mask);
  }

  const dayRate =
    scheduleDayRate != null && Number.isFinite(scheduleDayRate) && scheduleDayRate > 0
      ? scheduleDayRate
      : rentIsPerDay
        ? Math.max(0, monthlyRent)
        : denom > 0
          ? monthlyRent / denom
          : 0;

  const scheduledOwed = scheduledDays * dayRate;
  const creditValue = creditedDays * dayRate;
  const tenantOwes = billableDays * dayRate;

  return {
    scheduledDays,
    creditedDays,
    billableDays,
    dayRate,
    scheduledOwed,
    creditValue,
    tenantOwes,
    workDateKeys,
  };
}

function billingPeriodKeyMonth(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

/** ISO week: Monday start; week 1 contains Jan 4. */
export function getISOWeekYearAndNumber(d: Date): { isoYear: number; isoWeek: number } {
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0, 0);
  const day = (t.getDay() + 6) % 7;
  const thursday = new Date(t);
  thursday.setDate(t.getDate() - day + 3);
  const isoYear = thursday.getFullYear();
  const jan4 = new Date(isoYear, 0, 4, 12, 0, 0, 0);
  const jan4Day = (jan4.getDay() + 6) % 7;
  const week1Mon = new Date(jan4);
  week1Mon.setDate(jan4.getDate() - jan4Day);
  const diffDays = Math.round((t.getTime() - week1Mon.getTime()) / 86400000);
  const isoWeek = Math.floor(diffDays / 7) + 1;
  return { isoYear, isoWeek };
}

function billingPeriodKeyWeek(isoYear: number, isoWeek: number): string {
  return `${isoYear}-W${String(isoWeek).padStart(2, "0")}`;
}

function startEndOfISOWeek(isoYear: number, isoWeek: number): { from: Date; to: Date } {
  const jan4 = new Date(isoYear, 0, 4, 12, 0, 0, 0);
  const d = (jan4.getDay() + 6) % 7;
  const week1Mon = new Date(jan4);
  week1Mon.setDate(jan4.getDate() - d);
  const from = new Date(week1Mon);
  from.setDate(week1Mon.getDate() + (isoWeek - 1) * 7);
  const to = new Date(from);
  to.setDate(from.getDate() + 6);
  return { from, to };
}

function billingPeriodKeyDay(y: number, m: number, d: number): string {
  return ymdParts(y, m, d);
}

function billingPeriodKeyCustomRange(from: Date, to: Date): string {
  const a = from.getFullYear() * 10000 + (from.getMonth() + 1) * 100 + from.getDate();
  const b = to.getFullYear() * 10000 + (to.getMonth() + 1) * 100 + to.getDate();
  return `${a}-${b}`;
}

export type PeriodView = "month" | "week" | "day" | "custom";

export function resolveSchedulePeriod(args: {
  view: PeriodView;
  year: number;
  month: number;
  day?: number;
  isoWeek?: number;
  /** ISO week year (defaults from year/month anchor when omitted). */
  isoYear?: number;
  customFrom?: string;
  customTo?: string;
}): { from: Date; to: Date; periodKey: string; label: string } | { error: string } {
  const { view, year, month } = args;

  if (view === "month") {
    if (month < 1 || month > 12) return { error: "Invalid month" };
    const from = startOfLocalDay(year, month, 1);
    const last = new Date(year, month, 0).getDate();
    const to = endOfLocalDay(year, month, last);
    const key = billingPeriodKeyMonth(year, month);
    const label = from.toLocaleString("en-US", { month: "long", year: "numeric" });
    return { from, to, periodKey: key, label };
  }

  if (view === "week") {
    const ref = new Date(year, month - 1, 15, 12, 0, 0, 0);
    const def = getISOWeekYearAndNumber(ref);
    const iw = args.isoWeek ?? def.isoWeek;
    const iy = args.isoYear ?? def.isoYear;
    const { from, to } = startEndOfISOWeek(iy, iw);
    const key = billingPeriodKeyWeek(iy, iw);
    const label = `Week ${iw}, ${iy} (${dateKeyFromDate(from)} – ${dateKeyFromDate(to)})`;
    return { from, to, periodKey: key, label };
  }

  if (view === "day") {
    const d = args.day ?? 1;
    const last = new Date(year, month, 0).getDate();
    if (d < 1 || d > last) return { error: "Invalid day" };
    const from = startOfLocalDay(year, month, d);
    const to = from;
    const key = billingPeriodKeyDay(year, month, d);
    return { from, to, periodKey: key, label: dateKeyFromDate(from) };
  }

  if (view === "custom") {
    const fs = args.customFrom?.trim();
    const ts = args.customTo?.trim();
    if (!fs || !ts) return { error: "Custom range requires from and to dates" };
    const [fy, fm, fd] = fs.split("-").map(Number);
    const [ty, tm, td] = ts.split("-").map(Number);
    const from = startOfLocalDay(fy, fm, fd);
    const to = endOfLocalDay(ty, tm, td);
    if (from.getTime() > to.getTime()) return { error: "From date must be before to date" };
    const key = billingPeriodKeyCustomRange(from, to);
    return { from, to, periodKey: key, label: `${fs} → ${ts}` };
  }

  return { error: "Unknown period view" };
}
