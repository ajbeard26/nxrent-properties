import { tourDayLabel, type TourWindow } from "@/lib/tour-slots";

export type PublicHoliday = {
  date: string;
  label?: string;
  closed?: boolean;
};

export type PublicHoursDayRow = {
  day: number;
  label: string;
  closed: boolean;
  start?: string;
  end?: string;
  display: string;
};

const TIME_RE = /^\d{2}:\d{2}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_HOLIDAYS = 40;
const DEFAULT_TZ = "America/New_York";

function validWindows(value: unknown): TourWindow[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is TourWindow => {
    if (!item || typeof item !== "object") return false;
    const row = item as Record<string, unknown>;
    return (
      Number.isInteger(row.day) &&
      Number(row.day) >= 0 &&
      Number(row.day) <= 6 &&
      TIME_RE.test(String(row.start)) &&
      TIME_RE.test(String(row.end))
    );
  });
}

export function normalizePublicPageHours(value: unknown): TourWindow[] {
  return validWindows(value);
}

export function normalizePublicPageHolidays(value: unknown): PublicHoliday[] {
  if (!Array.isArray(value)) return [];
  const out: PublicHoliday[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const date = String(row.date ?? "").trim();
    if (!DATE_RE.test(date)) continue;
    const label = String(row.label ?? "").trim().slice(0, 80) || undefined;
    out.push({
      date,
      ...(label ? { label } : {}),
      closed: row.closed !== false,
    });
    if (out.length >= MAX_HOLIDAYS) break;
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

function zonedParts(now: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: timeZone || DEFAULT_TZ,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const day = weekdayMap[parts.weekday ?? ""] ?? now.getDay();
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const hour = Number(parts.hour === "24" ? "0" : parts.hour);
  const minute = Number(parts.minute);
  return { day, date, minutes: hour * 60 + minute };
}

function parseHm(value: string): number {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}

function formatHm(value: string): string {
  const [hRaw, m] = value.split(":").map(Number);
  const h = hRaw % 24;
  const ampm = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, "0")} ${ampm}`;
}

function buildPublicHoursWeek(hours: unknown): PublicHoursDayRow[] {
  const windows = normalizePublicPageHours(hours);
  return [1, 2, 3, 4, 5, 6, 0].map((day) => {
    const window = windows.find((w) => w.day === day);
    if (!window) {
      return { day, label: tourDayLabel(day), closed: true, display: "Closed" };
    }
    return {
      day,
      label: tourDayLabel(day),
      closed: false,
      start: window.start,
      end: window.end,
      display: `${formatHm(window.start)} – ${formatHm(window.end)}`,
    };
  });
}

export function getPublicHoursStatus(options: {
  hours: unknown;
  holidays: unknown;
  timeZone?: string | null;
  now?: Date;
}): {
  hasHours: boolean;
  closedToday: boolean;
  openNow: boolean;
  statusLabel: string;
  holidayLabel: string | null;
  todayDisplay: string | null;
  week: PublicHoursDayRow[];
  upcomingHolidays: PublicHoliday[];
} {
  const week = buildPublicHoursWeek(options.hours);
  const holidays = normalizePublicPageHolidays(options.holidays);
  const hasHours = week.some((d) => !d.closed);
  if (!hasHours && holidays.length === 0) {
    return {
      hasHours: false,
      closedToday: false,
      openNow: false,
      statusLabel: "",
      holidayLabel: null,
      todayDisplay: null,
      week,
      upcomingHolidays: [],
    };
  }

  const tz = options.timeZone?.trim() || DEFAULT_TZ;
  const now = options.now ?? new Date();
  const { day, date, minutes } = zonedParts(now, tz);
  const holiday = holidays.find((h) => h.date === date);
  const todayRow = week.find((w) => w.day === day) ?? null;

  if (holiday?.closed !== false && holiday) {
    return {
      hasHours,
      closedToday: true,
      openNow: false,
      statusLabel: holiday.label ? `Closed — ${holiday.label}` : "Closed today",
      holidayLabel: holiday.label ?? "Holiday",
      todayDisplay: "Closed",
      week,
      upcomingHolidays: holidays.filter((h) => h.date >= date).slice(0, 6),
    };
  }

  if (!todayRow || todayRow.closed || !todayRow.start || !todayRow.end) {
    return {
      hasHours,
      closedToday: true,
      openNow: false,
      statusLabel: "Closed today",
      holidayLabel: null,
      todayDisplay: "Closed",
      week,
      upcomingHolidays: holidays.filter((h) => h.date >= date).slice(0, 6),
    };
  }

  const openNow = minutes >= parseHm(todayRow.start) && minutes < parseHm(todayRow.end);
  return {
    hasHours,
    closedToday: false,
    openNow,
    statusLabel: openNow ? `Open now · until ${formatHm(todayRow.end)}` : `Closed · opens ${formatHm(todayRow.start)}`,
    holidayLabel: null,
    todayDisplay: todayRow.display,
    week,
    upcomingHolidays: holidays.filter((h) => h.date >= date).slice(0, 6),
  };
}

export function hoursToOpeningHoursSpecification(hours: unknown): Array<Record<string, unknown>> {
  const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  return normalizePublicPageHours(hours).map((w) => ({
    "@type": "OpeningHoursSpecification",
    dayOfWeek: `https://schema.org/${dayNames[w.day]}`,
    opens: w.start,
    closes: w.end,
  }));
}
