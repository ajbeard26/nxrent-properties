import "server-only";

import { prisma } from "@/lib/prisma";
import {
  GRAPH_SECRET_MASK,
  WEEKDAYS,
  type DayWindow,
  type SalesMeetingSettings,
  type WeekdayKey,
} from "@/lib/sales-meeting-settings-client";

const SALES_MEETING_SETTINGS_KEY = "sales_meeting_settings";

export type { SalesMeetingSettings, WeekdayKey };

function defaultDay(): DayWindow {
  return { enabled: true, start: "12:00", end: "16:00" };
}

function defaultSalesMeetingSettings(): SalesMeetingSettings {
  return {
    timezone: "America/New_York",
    slotMinutes: 30,
    durationMinutes: 30,
    bufferMinutes: 0,
    publicEnabled: true,
    organizerUserId: "",
    titleTemplate: "NXRENT walkthrough — {guestName}",
    week: {
      mon: defaultDay(),
      tue: defaultDay(),
      wed: defaultDay(),
      thu: defaultDay(),
      fri: defaultDay(),
      sat: defaultDay(),
      sun: defaultDay(),
    },
    graphTenantId: "",
    graphClientId: "",
    graphClientSecret: "",
    graphOrganizer: "",
  };
}

function parseHm(raw: string): string | null {
  const m = String(raw || "")
    .trim()
    .match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min) || h < 0 || h > 23 || min < 0 || min > 59) {
    return null;
  }
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

function hmToMinutes(hm: string): number {
  const [h, m] = hm.split(":").map(Number);
  return h * 60 + m;
}

function normalizeSalesMeetingSettings(
  raw: unknown,
  opts?: { previousSecret?: string | null },
): SalesMeetingSettings {
  const base = defaultSalesMeetingSettings();
  if (!raw || typeof raw !== "object") return base;
  const o = raw as Record<string, unknown>;

  const timezone =
    typeof o.timezone === "string" && o.timezone.trim() ? o.timezone.trim().slice(0, 64) : base.timezone;

  const slotMinutes = Math.min(120, Math.max(15, Number(o.slotMinutes) || base.slotMinutes));
  const durationMinutes = Math.min(180, Math.max(15, Number(o.durationMinutes) || base.durationMinutes));
  const bufferMinutes = Math.min(60, Math.max(0, Number(o.bufferMinutes) || 0));
  const publicEnabled = o.publicEnabled !== false && o.publicEnabled !== "false" && o.publicEnabled !== 0;

  const graphOrganizer =
    typeof o.graphOrganizer === "string"
      ? o.graphOrganizer.trim().slice(0, 320)
      : typeof o.organizerUserId === "string"
        ? o.organizerUserId.trim().slice(0, 320)
        : "";
  const organizerUserId = graphOrganizer;

  const titleTemplate =
    typeof o.titleTemplate === "string" && o.titleTemplate.trim()
      ? o.titleTemplate.trim().slice(0, 200)
      : base.titleTemplate;

  const graphTenantId =
    typeof o.graphTenantId === "string" ? o.graphTenantId.trim().slice(0, 80) : "";
  const graphClientId =
    typeof o.graphClientId === "string" ? o.graphClientId.trim().slice(0, 80) : "";

  let graphClientSecret =
    typeof o.graphClientSecret === "string" ? o.graphClientSecret.trim().slice(0, 256) : "";
  if (!graphClientSecret || graphClientSecret === GRAPH_SECRET_MASK) {
    graphClientSecret = (opts?.previousSecret || "").trim();
  }

  const weekIn = o.week && typeof o.week === "object" ? (o.week as Record<string, unknown>) : {};
  const week = { ...base.week };
  for (const day of WEEKDAYS) {
    const d = weekIn[day];
    if (!d || typeof d !== "object") continue;
    const row = d as Record<string, unknown>;
    const start = parseHm(String(row.start ?? base.week[day].start)) ?? base.week[day].start;
    const end = parseHm(String(row.end ?? base.week[day].end)) ?? base.week[day].end;
    const enabled = row.enabled !== false && row.enabled !== "false" && row.enabled !== 0;
    week[day] = {
      enabled: enabled && hmToMinutes(end) > hmToMinutes(start),
      start,
      end,
    };
  }

  return {
    timezone,
    slotMinutes,
    durationMinutes,
    bufferMinutes,
    publicEnabled,
    organizerUserId,
    titleTemplate,
    week,
    graphTenantId,
    graphClientId,
    graphClientSecret,
    graphOrganizer,
  };
}

export async function resolveSalesMeetingSettings(): Promise<SalesMeetingSettings> {
  try {
    const row = await prisma.systemConfig.findUnique({
      where: { key: SALES_MEETING_SETTINGS_KEY },
      select: { value: true },
    });
    if (!row?.value) return defaultSalesMeetingSettings();
    return normalizeSalesMeetingSettings(JSON.parse(row.value));
  } catch {
    return defaultSalesMeetingSettings();
  }
}

export async function saveSalesMeetingSettings(raw: unknown): Promise<SalesMeetingSettings> {
  const previous = await resolveSalesMeetingSettings();
  const settings = normalizeSalesMeetingSettings(raw, {
    previousSecret: previous.graphClientSecret,
  });
  await prisma.systemConfig.upsert({
    where: { key: SALES_MEETING_SETTINGS_KEY },
    create: { key: SALES_MEETING_SETTINGS_KEY, value: JSON.stringify(settings) },
    update: { value: JSON.stringify(settings) },
  });
  return settings;
}

/** Safe for admin JSON — secret masked. */
export function publicSalesMeetingSettings(settings: SalesMeetingSettings): SalesMeetingSettings & {
  graphSecretSet: boolean;
} {
  const secretSet = Boolean(settings.graphClientSecret.trim());
  return {
    ...settings,
    graphClientSecret: secretSet ? GRAPH_SECRET_MASK : "",
    graphSecretSet: secretSet,
  };
}

export function graphConfigFromSettings(settings: SalesMeetingSettings): {
  configured: boolean;
  tenantId: string;
  clientId: string;
  clientSecret: string;
  organizer: string;
  missing: string[];
} {
  const tenantId = settings.graphTenantId.trim();
  const clientId = settings.graphClientId.trim();
  const clientSecret = settings.graphClientSecret.trim();
  const organizer = (settings.graphOrganizer || settings.organizerUserId).trim();
  const missing: string[] = [];
  if (!tenantId) missing.push("Tenant ID");
  if (!clientId) missing.push("Client ID");
  if (!clientSecret) missing.push("Client secret");
  if (!organizer) missing.push("Organizer mailbox");
  return {
    configured: missing.length === 0,
    tenantId,
    clientId,
    clientSecret,
    organizer,
    missing,
  };
}

/** JS getDay(): 0=Sun … 6=Sat → our WeekdayKey */
export function weekdayKeyFromJsDay(jsDay: number): WeekdayKey {
  const map: WeekdayKey[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  return map[jsDay] ?? "mon";
}

export { hmToMinutes };
