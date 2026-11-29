/** UTC calendar helpers for renter birthday / anniversary milestones. */

export function utcDayStart(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** Next occurrence of month/day on or after `from` (UTC date parts). */
export function nextAnnualUtcDate(monthIndex: number, day: number, from: Date): Date {
  const y = from.getUTCFullYear();
  let next = new Date(Date.UTC(y, monthIndex, day));
  if (next < utcDayStart(from)) {
    next = new Date(Date.UTC(y + 1, monthIndex, day));
  }
  return next;
}

export function daysUntilUtc(from: Date, to: Date): number {
  return Math.round((utcDayStart(to).getTime() - utcDayStart(from).getTime()) / 86_400_000);
}

export function parseBirthDateUtc(isoOrDate: string | Date): { month: number; day: number } | null {
  const d = typeof isoOrDate === "string" ? new Date(`${isoOrDate.slice(0, 10)}T12:00:00.000Z`) : isoOrDate;
  if (Number.isNaN(d.getTime())) return null;
  return { month: d.getUTCMonth(), day: d.getUTCDate() };
}
