/** Calendar and clock helpers that follow an IANA time zone. Storage stays UTC. */

const DEFAULT_BUSINESS_TIME_ZONE = "America/New_York";

type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
};

function safeTimeZone(timeZone: string | null | undefined): string {
  const candidate = timeZone?.trim() || DEFAULT_BUSINESS_TIME_ZONE;
  try {
    Intl.DateTimeFormat("en-US", { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return DEFAULT_BUSINESS_TIME_ZONE;
  }
}

export function zonedParts(date: Date, timeZone: string | null | undefined): ZonedParts {
  const zone = safeTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? "0");
  let hour = pick("hour");
  if (hour === 24) hour = 0;
  return { year: pick("year"), month: pick("month"), day: pick("day"), hour };
}

/** Whole calendar days from `earlier` to `later` in `timeZone` (negative when later is first). */
export function zonedCalendarDaysBetween(
  earlier: Date,
  later: Date,
  timeZone: string | null | undefined,
): number {
  const start = zonedParts(earlier, timeZone);
  const end = zonedParts(later, timeZone);
  const startUtc = Date.UTC(start.year, start.month - 1, start.day);
  const endUtc = Date.UTC(end.year, end.month - 1, end.day);
  return Math.round((endUtc - startUtc) / 86_400_000);
}

/** Days after a due instant, using the business time zone's calendar. */
export function calendarDaysAfterDueInZone(
  dueDate: Date,
  now: Date,
  timeZone: string | null | undefined,
): number {
  return zonedCalendarDaysBetween(dueDate, now, timeZone);
}

/** Days until a future instant in the business time zone (negative once it has passed). */
export function calendarDaysUntilInZone(
  target: Date,
  now: Date,
  timeZone: string | null | undefined,
): number {
  return zonedCalendarDaysBetween(now, target, timeZone);
}

/** Local hour is quiet from 21:00 through 07:59. 08:00 is allowed. */
export function isSmsQuietHours(now: Date, timeZone: string | null | undefined): boolean {
  const hour = zonedParts(now, timeZone).hour;
  return hour >= 21 || hour < 8;
}
