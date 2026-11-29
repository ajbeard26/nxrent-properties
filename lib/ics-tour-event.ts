/** Build RFC 5545 ICS calendar data for waitlist tour invitations. */

type TourIcsEventInput = {
  uid: string;
  title: string;
  description: string;
  location?: string | null;
  startsAt: Date;
  /** Defaults to 30 minutes after start. */
  endsAt?: Date;
  organizerEmail?: string | null;
};

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

function formatIcsUtc(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
    `T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`
  );
}

function buildTourIcsContent(input: TourIcsEventInput): string {
  const end = input.endsAt ?? new Date(input.startsAt.getTime() + 30 * 60 * 1000);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//NXRENT//Tour Invite//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:REQUEST",
    "BEGIN:VEVENT",
    `UID:${escapeIcsText(input.uid)}`,
    `DTSTAMP:${formatIcsUtc(new Date())}`,
    `DTSTART:${formatIcsUtc(input.startsAt)}`,
    `DTEND:${formatIcsUtc(end)}`,
    `SUMMARY:${escapeIcsText(input.title)}`,
    `DESCRIPTION:${escapeIcsText(input.description)}`,
  ];
  if (input.location?.trim()) {
    lines.push(`LOCATION:${escapeIcsText(input.location.trim())}`);
  }
  if (input.organizerEmail?.trim()) {
    lines.push(`ORGANIZER:mailto:${escapeIcsText(input.organizerEmail.trim())}`);
  }
  lines.push("END:VEVENT", "END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}

export function buildTourIcsBuffer(input: TourIcsEventInput): Buffer {
  return Buffer.from(buildTourIcsContent(input), "utf8");
}

/** Google Calendar “add event” deep link (works without attachment). */
export function buildGoogleCalendarTourUrl(input: TourIcsEventInput): string {
  const end = input.endsAt ?? new Date(input.startsAt.getTime() + 30 * 60 * 1000);
  const fmt = (d: Date) => formatIcsUtc(d).replace(/[-:]/g, "");
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: input.title,
    dates: `${fmt(input.startsAt)}/${fmt(end)}`,
    details: input.description,
  });
  if (input.location?.trim()) params.set("location", input.location.trim());
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
