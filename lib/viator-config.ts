/**
 * Viator Partner API credentials — SystemConfig first, then env fallback.
 * Admin: /admin/tools/platform → Benefits Center (Viator).
 */

import "server-only";

import { prisma } from "@/lib/prisma";

export const VIATOR_CONFIG_KEYS = {
  apiKey: "platform.viator.api_key",
  apiBaseUrl: "platform.viator.api_base_url",
  campaignValue: "platform.viator.campaign_value",
} as const;

const VIATOR_DEFAULT_PRODUCTION_BASE = "https://api.viator.com/partner";
const VIATOR_DEFAULT_SANDBOX_BASE = "https://api.sandbox.viator.com/partner";

async function getDbValue(key: string): Promise<string> {
  try {
    const row = await prisma.systemConfig.findUnique({ where: { key } });
    return row?.value?.trim() ?? "";
  } catch {
    return "";
  }
}

function defaultViatorApiBaseUrl(): string {
  return process.env.NODE_ENV === "production"
    ? VIATOR_DEFAULT_PRODUCTION_BASE
    : VIATOR_DEFAULT_SANDBOX_BASE;
}

export function isAllowedViatorApiBaseUrl(raw: string): boolean {
  try {
    const url = new URL(raw.replace(/\/$/, ""));
    if (url.protocol !== "https:") return false;
    return (
      url.hostname === "api.viator.com" ||
      url.hostname === "api.sandbox.viator.com"
    );
  } catch {
    return false;
  }
}

export async function getViatorRuntimeConfig(): Promise<{
  apiKey: string;
  apiBaseUrl: string;
  campaignValue: string;
}> {
  const [dbKey, dbBase, dbCampaign] = await Promise.all([
    getDbValue(VIATOR_CONFIG_KEYS.apiKey),
    getDbValue(VIATOR_CONFIG_KEYS.apiBaseUrl),
    getDbValue(VIATOR_CONFIG_KEYS.campaignValue),
  ]);

  const envKey = process.env.VIATOR_API_KEY?.trim() ?? "";
  const envBase = process.env.VIATOR_API_BASE_URL?.trim() ?? "";
  const envCampaign = process.env.VIATOR_CAMPAIGN_VALUE?.trim() ?? "";

  const apiKey = dbKey || envKey;
  const apiBaseUrl = (dbBase || envBase || defaultViatorApiBaseUrl()).replace(/\/$/, "");
  const campaignValue = dbCampaign || envCampaign || "nxrent";

  return { apiKey, apiBaseUrl, campaignValue };
}

export async function getViatorAdminStatus(): Promise<{
  apiKeyConfigured: boolean;
  apiKeySource: "database" | "env" | null;
  apiBaseUrl: string;
  apiBaseUrlSource: "database" | "env" | "default";
  campaignValue: string;
  campaignSource: "database" | "env" | "default";
}> {
  const [dbKey, dbBase, dbCampaign] = await Promise.all([
    getDbValue(VIATOR_CONFIG_KEYS.apiKey),
    getDbValue(VIATOR_CONFIG_KEYS.apiBaseUrl),
    getDbValue(VIATOR_CONFIG_KEYS.campaignValue),
  ]);

  const envKey = process.env.VIATOR_API_KEY?.trim() ?? "";
  const envBase = process.env.VIATOR_API_BASE_URL?.trim() ?? "";
  const envCampaign = process.env.VIATOR_CAMPAIGN_VALUE?.trim() ?? "";

  let apiKeySource: "database" | "env" | null = null;
  if (dbKey) apiKeySource = "database";
  else if (envKey) apiKeySource = "env";

  let apiBaseUrlSource: "database" | "env" | "default" = "default";
  let apiBaseUrl = defaultViatorApiBaseUrl();
  if (dbBase) {
    apiBaseUrlSource = "database";
    apiBaseUrl = dbBase.replace(/\/$/, "");
  } else if (envBase) {
    apiBaseUrlSource = "env";
    apiBaseUrl = envBase.replace(/\/$/, "");
  }

  let campaignSource: "database" | "env" | "default" = "default";
  let campaignValue = "nxrent";
  if (dbCampaign) {
    campaignSource = "database";
    campaignValue = dbCampaign;
  } else if (envCampaign) {
    campaignSource = "env";
    campaignValue = envCampaign;
  }

  return {
    apiKeyConfigured: Boolean(dbKey || envKey),
    apiKeySource,
    apiBaseUrl,
    apiBaseUrlSource,
    campaignValue,
    campaignSource,
  };
}
