/**
 * Trip.com affiliate settings — SystemConfig first, then env fallback.
 * Admin: /admin/tools/platform → Benefits Center (Trip.com).
 */

import "server-only";

import { prisma } from "@/lib/prisma";
import {
  TRIP_DEFAULT_ALLIANCE_ID,
  TRIP_DEFAULT_SHORT_LINK,
  TRIP_DEFAULT_SITE_ID,
  defaultTripAffiliateConfig,
  type TripAffiliateConfig,
} from "@/lib/trip-shared";

export const TRIP_CONFIG_KEYS = {
  allianceId: "platform.trip.alliance_id",
  siteId: "platform.trip.site_id",
  tripSub1: "platform.trip.trip_sub1",
  embedHtml: "platform.trip.embed_html",
  shortLink: "platform.trip.short_link",
} as const;

const MAX_EMBED_HTML = 20_000;
const TRIP_SCRIPT_SRC_PATTERN =
  /^https:\/\/([a-z0-9-]+\.)*((trip\.com)|(tripcdn\.com))(\/|$)/i;

async function getDbValue(key: string): Promise<string> {
  try {
    const row = await prisma.systemConfig.findUnique({ where: { key } });
    return row?.value?.trim() ?? "";
  } catch {
    return "";
  }
}

export function sanitizeTripEmbedHtml(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.length > MAX_EMBED_HTML) {
    throw new Error(`Embed HTML must be ${MAX_EMBED_HTML.toLocaleString()} characters or fewer`);
  }

  const lower = trimmed.toLowerCase();
  if (
    /javascript:/i.test(trimmed) ||
    /data:text\/html/i.test(trimmed) ||
    /\bon[a-z]+\s*=/i.test(trimmed) ||
    /<iframe/i.test(trimmed) ||
    /<object/i.test(trimmed) ||
    /<embed/i.test(trimmed) ||
    /<link/i.test(trimmed) ||
    /<meta/i.test(trimmed) ||
    /<base/i.test(trimmed) ||
    /<form/i.test(trimmed)
  ) {
    throw new Error("Embed HTML contains unsupported markup");
  }

  if (!/<script/i.test(trimmed)) {
    throw new Error("Embed HTML must include a Trip.com affiliate script snippet");
  }

  const scriptTags = trimmed.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) ?? [];
  if (scriptTags.length === 0) {
    throw new Error("Embed HTML must include a Trip.com affiliate script snippet");
  }

  for (const tag of scriptTags) {
    const srcMatch = tag.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
    const src = srcMatch?.[1]?.trim() ?? "";

    if (src) {
      if (!TRIP_SCRIPT_SRC_PATTERN.test(src)) {
        throw new Error("Embed scripts must load from trip.com or tripcdn.com");
      }
      continue;
    }

    throw new Error("Inline embed scripts are not allowed — use Trip.com script src URLs only");
  }

  if (!/(trip\.com|tripcdn\.com)/i.test(lower)) {
    throw new Error("Embed HTML must come from Trip.com affiliate tools");
  }

  return trimmed;
}

export async function getTripRuntimeConfig(): Promise<TripAffiliateConfig> {
  const defaults = defaultTripAffiliateConfig();
  const [dbAlliance, dbSite, dbSub1, dbEmbed] = await Promise.all([
    getDbValue(TRIP_CONFIG_KEYS.allianceId),
    getDbValue(TRIP_CONFIG_KEYS.siteId),
    getDbValue(TRIP_CONFIG_KEYS.tripSub1),
    getDbValue(TRIP_CONFIG_KEYS.embedHtml),
  ]);

  const envAlliance = process.env.TRIP_ALLIANCE_ID?.trim() ?? "";
  const envSite = process.env.TRIP_SITE_ID?.trim() ?? "";
  const envSub1 = process.env.TRIP_SUB1?.trim() ?? "";
  const envEmbed = process.env.TRIP_EMBED_HTML?.trim() ?? "";

  const rawEmbed = dbEmbed || envEmbed || "";
  let embedHtml: string | null = null;
  if (rawEmbed) {
    try {
      embedHtml = sanitizeTripEmbedHtml(rawEmbed);
    } catch {
      embedHtml = null;
    }
  }

  return {
    allianceId: dbAlliance || envAlliance || defaults.allianceId || TRIP_DEFAULT_ALLIANCE_ID,
    siteId: dbSite || envSite || defaults.siteId || TRIP_DEFAULT_SITE_ID,
    tripSub1: dbSub1 || envSub1 || defaults.tripSub1,
    embedHtml,
  };
}

export async function getTripAdminStatus(): Promise<{
  allianceId: string;
  siteId: string;
  tripSub1: string;
  shortLink: string;
  embedConfigured: boolean;
  embedSource: "database" | "env" | null;
  allianceSource: "database" | "env" | "default";
  siteSource: "database" | "env" | "default";
  tripSub1Source: "database" | "env" | "default";
}> {
  const [dbAlliance, dbSite, dbSub1, dbEmbed, dbShort] = await Promise.all([
    getDbValue(TRIP_CONFIG_KEYS.allianceId),
    getDbValue(TRIP_CONFIG_KEYS.siteId),
    getDbValue(TRIP_CONFIG_KEYS.tripSub1),
    getDbValue(TRIP_CONFIG_KEYS.embedHtml),
    getDbValue(TRIP_CONFIG_KEYS.shortLink),
  ]);

  const envAlliance = process.env.TRIP_ALLIANCE_ID?.trim() ?? "";
  const envSite = process.env.TRIP_SITE_ID?.trim() ?? "";
  const envSub1 = process.env.TRIP_SUB1?.trim() ?? "";
  const envEmbed = process.env.TRIP_EMBED_HTML?.trim() ?? "";
  const envShort = process.env.TRIP_SHORT_LINK?.trim() ?? "";

  let allianceSource: "database" | "env" | "default" = "default";
  let allianceId = TRIP_DEFAULT_ALLIANCE_ID;
  if (dbAlliance) {
    allianceSource = "database";
    allianceId = dbAlliance;
  } else if (envAlliance) {
    allianceSource = "env";
    allianceId = envAlliance;
  }

  let siteSource: "database" | "env" | "default" = "default";
  let siteId = TRIP_DEFAULT_SITE_ID;
  if (dbSite) {
    siteSource = "database";
    siteId = dbSite;
  } else if (envSite) {
    siteSource = "env";
    siteId = envSite;
  }

  let tripSub1Source: "database" | "env" | "default" = "default";
  let tripSub1 = defaultTripAffiliateConfig().tripSub1;
  if (dbSub1) {
    tripSub1Source = "database";
    tripSub1 = dbSub1;
  } else if (envSub1) {
    tripSub1Source = "env";
    tripSub1 = envSub1;
  }

  let embedSource: "database" | "env" | null = null;
  if (dbEmbed) embedSource = "database";
  else if (envEmbed) embedSource = "env";

  let shortLink = TRIP_DEFAULT_SHORT_LINK;
  if (dbShort) shortLink = dbShort;
  else if (envShort) shortLink = envShort;

  return {
    allianceId,
    siteId,
    tripSub1,
    shortLink,
    embedConfigured: Boolean(dbEmbed || envEmbed),
    embedSource,
    allianceSource,
    siteSource,
    tripSub1Source,
  };
}
