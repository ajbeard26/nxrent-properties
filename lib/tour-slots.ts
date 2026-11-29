export type TourWindow = { day: number; start: string; end: string };

const DEFAULT_WINDOWS: TourWindow[] = [1, 2, 3, 4, 5].map((day) => ({ day, start: "10:00", end: "16:00" }));

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function tourDayLabel(day: number) {
  return DAY_LABELS[day] ?? `Day ${day}`;
}

function validTourWindows(value: unknown): TourWindow[] {
  if (!Array.isArray(value)) return DEFAULT_WINDOWS;
  const windows = value.filter((item): item is TourWindow => {
    if (!item || typeof item !== "object") return false;
    const row = item as Record<string, unknown>;
    return (
      Number.isInteger(row.day) &&
      Number(row.day) >= 0 &&
      Number(row.day) <= 6 &&
      /^\d{2}:\d{2}$/.test(String(row.start)) &&
      /^\d{2}:\d{2}$/.test(String(row.end))
    );
  });
  return windows.length ? windows : DEFAULT_WINDOWS;
}

function overlapsBooked(slotStart: Date, durationMinutes: number, bufferMinutes: number, bookedAt: Date[]) {
  const slotEnd = slotStart.getTime() + durationMinutes * 60_000;
  const pad = Math.max(0, bufferMinutes) * 60_000;
  return bookedAt.some((booked) => {
    const bookedStart = booked.getTime() - pad;
    const bookedEnd = booked.getTime() + durationMinutes * 60_000 + pad;
    return slotStart.getTime() < bookedEnd && slotEnd > bookedStart;
  });
}

export function buildTourSlots(options: {
  now?: Date;
  days?: number;
  durationMinutes: number;
  /** Minutes of padding before/after each booked appointment. */
  bufferMinutes?: number;
  availability: unknown;
  bookedAt: Date[];
}) {
  const now = options.now ?? new Date();
  const duration = Math.min(120, Math.max(15, options.durationMinutes));
  const buffer = Math.min(120, Math.max(0, options.bufferMinutes ?? 0));
  const windows = validTourWindows(options.availability);
  const slots: Date[] = [];
  for (let offset = 1; offset <= (options.days ?? 14); offset++) {
    const day = new Date(now);
    day.setDate(day.getDate() + offset);
    const dayWindows = windows.filter((window) => window.day === day.getDay());
    for (const window of dayWindows) {
      const [startHour, startMinute] = window.start.split(":").map(Number);
      const [endHour, endMinute] = window.end.split(":").map(Number);
      const cursor = new Date(day);
      cursor.setHours(startHour, startMinute, 0, 0);
      const end = new Date(day);
      end.setHours(endHour, endMinute, 0, 0);
      while (cursor.getTime() + duration * 60_000 <= end.getTime()) {
        if (!overlapsBooked(cursor, duration, buffer, options.bookedAt)) {
          slots.push(new Date(cursor));
        }
        cursor.setMinutes(cursor.getMinutes() + duration);
      }
    }
  }
  return slots;
}

export function normalizeTourAvailability(value: unknown): TourWindow[] {
  return validTourWindows(value);
}
