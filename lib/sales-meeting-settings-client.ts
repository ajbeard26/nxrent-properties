/** Client-safe sales meeting settings types (no server-only / prisma). */

export type WeekdayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export type DayWindow = {
  enabled: boolean;
  start: string;
  end: string;
};

export type SalesMeetingSettings = {
  timezone: string;
  slotMinutes: number;
  durationMinutes: number;
  bufferMinutes: number;
  publicEnabled: boolean;
  /** @deprecated use graphOrganizer */
  organizerUserId: string;
  titleTemplate: string;
  week: Record<WeekdayKey, DayWindow>;
  /** Azure AD tenant id */
  graphTenantId: string;
  /** App registration client id */
  graphClientId: string;
  /** App client secret (masked in API responses) */
  graphClientSecret: string;
  /** Organizer mailbox UPN / user id for Teams meetings */
  graphOrganizer: string;
};

export const WEEKDAYS: WeekdayKey[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export const GRAPH_SECRET_MASK = "••••••••";

export function weekdayLabel(key: WeekdayKey): string {
  const labels: Record<WeekdayKey, string> = {
    mon: "Monday",
    tue: "Tuesday",
    wed: "Wednesday",
    thu: "Thursday",
    fri: "Friday",
    sat: "Saturday",
    sun: "Sunday",
  };
  return labels[key];
}
