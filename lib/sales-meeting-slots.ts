import "server-only";

import { prisma } from "@/lib/prisma";
import {
  hmToMinutes,
  type SalesMeetingSettings,
  weekdayKeyFromJsDay,
} from "@/lib/sales-meeting-settings";

export type SalesMeetingSlot = {
  startAt: string;
  endAt: string;
};

function partsInZone(date: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    weekday: "short",
  });
  const map = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  const hour = map.hour === "24" ? "00" : map.hour;
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(hour),
    minute: Number(map.minute),
  };
}

/** Convert a local calendar date + HH:mm in `timeZone` to a UTC Date. */
function zonedLocalToUtc(
  year: number,
  month: number,
  day: number,
  hm: string,
  timeZone: string,
): Date {
  const [hh, mm] = hm.split(":").map(Number);
  // Guess UTC, then correct using the zone offset at that instant.
  let utc = new Date(Date.UTC(year, month - 1, day, hh, mm, 0));
  for (let i = 0; i < 3; i += 1) {
    const p = partsInZone(utc, timeZone);
    const asUtcMinutes = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) / 60_000;
    const wantMinutes = Date.UTC(year, month - 1, day, hh, mm) / 60_000;
    utc = new Date(utc.getTime() + (wantMinutes - asUtcMinutes) * 60_000);
  }
  return utc;
}

function jsDayInZone(date: Date, timeZone: string): number {
  const wd = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(date);
  const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return map[wd] ?? date.getUTCDay();
}

function addDaysUtcParts(
  year: number,
  month: number,
  day: number,
  add: number,
): { year: number; month: number; day: number } {
  const d = new Date(Date.UTC(year, month - 1, day + add));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

function overlaps(
  aStart: Date,
  aEnd: Date,
  bStart: Date,
  bEnd: Date,
  bufferMs: number,
): boolean {
  return aStart.getTime() < bEnd.getTime() + bufferMs && aEnd.getTime() + bufferMs > bStart.getTime();
}

export async function listOpenSalesMeetingSlots(opts: {
  settings: SalesMeetingSettings;
  from: Date;
  to: Date;
  excludeBookingId?: string | null;
}): Promise<SalesMeetingSlot[]> {
  const { settings, from, to } = opts;
  if (to.getTime() <= from.getTime()) return [];

  const bookings = await prisma.salesMeetingBooking.findMany({
    where: {
      status: "BOOKED",
      startAt: { lt: to },
      endAt: { gt: from },
      ...(opts.excludeBookingId ? { id: { not: opts.excludeBookingId } } : {}),
    },
    select: { startAt: true, endAt: true },
  });

  const bufferMs = settings.bufferMinutes * 60_000;
  const durationMs = settings.durationMinutes * 60_000;
  const stepMs = settings.slotMinutes * 60_000;
  const now = Date.now() + 5 * 60_000; // 5-minute lead time

  const startParts = partsInZone(from, settings.timezone);
  let cursor = { year: startParts.year, month: startParts.month, day: startParts.day };
  const endParts = partsInZone(to, settings.timezone);
  const endKey = endParts.year * 10_000 + endParts.month * 100 + endParts.day;

  const out: SalesMeetingSlot[] = [];

  for (let guard = 0; guard < 60; guard += 1) {
    const dayKey = cursor.year * 10_000 + cursor.month * 100 + cursor.day;
    if (dayKey > endKey) break;

    const noonGuess = zonedLocalToUtc(cursor.year, cursor.month, cursor.day, "12:00", settings.timezone);
    const jsDay = jsDayInZone(noonGuess, settings.timezone);
    const weekKey = weekdayKeyFromJsDay(jsDay);
    const window = settings.week[weekKey];

    if (window.enabled) {
      const windowStart = zonedLocalToUtc(
        cursor.year,
        cursor.month,
        cursor.day,
        window.start,
        settings.timezone,
      );
      const windowEnd = zonedLocalToUtc(
        cursor.year,
        cursor.month,
        cursor.day,
        window.end,
        settings.timezone,
      );

      for (
        let t = windowStart.getTime();
        t + durationMs <= windowEnd.getTime();
        t += stepMs
      ) {
        const slotStart = new Date(t);
        const slotEnd = new Date(t + durationMs);
        if (slotStart.getTime() < from.getTime() || slotEnd.getTime() > to.getTime()) continue;
        if (slotStart.getTime() < now) continue;

        const taken = bookings.some((b) =>
          overlaps(slotStart, slotEnd, b.startAt, b.endAt, bufferMs),
        );
        if (taken) continue;

        out.push({ startAt: slotStart.toISOString(), endAt: slotEnd.toISOString() });
      }
    }

    cursor = addDaysUtcParts(cursor.year, cursor.month, cursor.day, 1);
  }

  return out;
}

export function slotFitsSettings(
  settings: SalesMeetingSettings,
  startAt: Date,
  endAt: Date,
): boolean {
  const durationMs = settings.durationMinutes * 60_000;
  if (Math.abs(endAt.getTime() - startAt.getTime() - durationMs) > 60_000) return false;

  const p = partsInZone(startAt, settings.timezone);
  const jsDay = jsDayInZone(startAt, settings.timezone);
  const window = settings.week[weekdayKeyFromJsDay(jsDay)];
  if (!window.enabled) return false;

  const startMin = p.hour * 60 + p.minute;
  const endP = partsInZone(endAt, settings.timezone);
  const endMin = endP.hour * 60 + endP.minute;
  return startMin >= hmToMinutes(window.start) && endMin <= hmToMinutes(window.end);
}
