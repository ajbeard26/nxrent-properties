import "server-only";
import { prisma } from "@/lib/prisma";
import {
  sealPlatformConfigSecret,
  unsealPlatformConfigSecret,
} from "@/lib/platform-payment-secrets";

const AI_SUPPORT_CONFIG_KEYS = {
  enabled: "ai_support.enabled",
  welcome: "ai_support.welcome",
  monthlyBudgetCents: "ai_support.monthly_budget_cents",
  accountToolsEnabled: "ai_support.account_tools_enabled",
  rateLimitPerIp: "ai_support.rate_limit_per_ip",
  rateLimitPerUser: "ai_support.rate_limit_per_user",
  alertEmail: "ai_support.alert_email",
  openaiApiKey: "ai_support.openai_api_key",
  openaiModel: "ai_support.openai_model",
} as const;

export const DEFAULT_AI_SUPPORT_WELCOME =
  "Hi! 👋 Welcome to NXRENT. I'm your virtual support assistant. How can I help you today?";

export type AiSupportConfig = {
  enabled: boolean;
  welcome: string;
  monthlyBudgetCents: number;
  accountToolsEnabled: boolean;
  rateLimitPerIp: number;
  rateLimitPerUser: number;
  alertEmail: string;
  model: string;
  hasApiKey: boolean;
  apiKeySource: "database" | "env" | null;
  apiKeyHint: string | null;
};

const CACHE_MS = 15_000;
let cache: { public: AiSupportConfig; apiKey: string | null; exp: number } | null = null;

function envOpenAiApiKey(): string {
  return process.env.OPENAI_API_KEY?.trim() || process.env.NXRENT_OPENAI_API_KEY?.trim() || "";
}

function envOpenAiModel(): string {
  return process.env.OPENAI_MODEL?.trim() || process.env.NXRENT_OPENAI_MODEL?.trim() || "";
}

function sanitizeOpenAiModel(raw: string | undefined, fallback = "gpt-4o-mini"): string {
  const value = (raw || "").trim().slice(0, 80);
  if (!/^[a-zA-Z0-9._:-]+$/.test(value)) return fallback;
  return value;
}

function apiKeyHint(key: string | null): string | null {
  if (!key || key.length < 8) return null;
  return `••••${key.slice(-4)}`;
}

function parseBool(raw: string | undefined, fallback: boolean) {
  if (raw == null || raw === "") return fallback;
  const v = raw.trim().toLowerCase();
  if (v === "1" || v === "true" || v === "yes" || v === "on") return true;
  if (v === "0" || v === "false" || v === "no" || v === "off") return false;
  return fallback;
}

function parseIntSafe(raw: string | undefined, fallback: number) {
  if (raw == null || raw === "") return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
}

function invalidateAiSupportConfigCache() {
  cache = null;
}

export async function getAiSupportConfig(): Promise<AiSupportConfig> {
  const now = Date.now();
  if (cache && cache.exp > now) return cache.public;

  const keys = Object.values(AI_SUPPORT_CONFIG_KEYS);
  const rows = await prisma.systemConfig.findMany({ where: { key: { in: keys } } });
  const map = new Map(rows.map((r) => [r.key, r.value]));

  const dbKey = unsealPlatformConfigSecret(map.get(AI_SUPPORT_CONFIG_KEYS.openaiApiKey));
  const envKey = envOpenAiApiKey();
  const resolvedKey = dbKey || envKey;
  const apiKeySource: AiSupportConfig["apiKeySource"] = dbKey ? "database" : envKey ? "env" : null;
  const model = sanitizeOpenAiModel(
    map.get(AI_SUPPORT_CONFIG_KEYS.openaiModel) || envOpenAiModel(),
  );

  const publicConfig: AiSupportConfig = {
    enabled: parseBool(map.get(AI_SUPPORT_CONFIG_KEYS.enabled), true),
    welcome: (map.get(AI_SUPPORT_CONFIG_KEYS.welcome) || DEFAULT_AI_SUPPORT_WELCOME).trim() || DEFAULT_AI_SUPPORT_WELCOME,
    monthlyBudgetCents: Math.max(0, parseIntSafe(map.get(AI_SUPPORT_CONFIG_KEYS.monthlyBudgetCents), 5000)),
    accountToolsEnabled: parseBool(map.get(AI_SUPPORT_CONFIG_KEYS.accountToolsEnabled), true),
    rateLimitPerIp: Math.max(5, parseIntSafe(map.get(AI_SUPPORT_CONFIG_KEYS.rateLimitPerIp), 60)),
    rateLimitPerUser: Math.max(5, parseIntSafe(map.get(AI_SUPPORT_CONFIG_KEYS.rateLimitPerUser), 40)),
    alertEmail: (map.get(AI_SUPPORT_CONFIG_KEYS.alertEmail) || "").trim(),
    model,
    hasApiKey: Boolean(resolvedKey),
    apiKeySource,
    apiKeyHint: apiKeyHint(resolvedKey),
  };

  cache = { public: publicConfig, apiKey: resolvedKey || null, exp: now + CACHE_MS };
  return publicConfig;
}

export async function resolveOpenAiApiKey(): Promise<string | null> {
  await getAiSupportConfig();
  return cache?.apiKey ?? null;
}

export async function resolveOpenAiModel(): Promise<string> {
  const cfg = await getAiSupportConfig();
  return cfg.model;
}

function looksLikeSecretPlaceholder(value: string) {
  return /^[•*]+$/.test(value) || /^(saved|unchanged|configured)$/i.test(value);
}

export async function saveAiSupportConfig(patch: Partial<{
  enabled: boolean;
  welcome: string;
  monthlyBudgetCents: number;
  accountToolsEnabled: boolean;
  rateLimitPerIp: number;
  rateLimitPerUser: number;
  alertEmail: string;
  model: string;
  openaiApiKey: string;
  clearApiKey: boolean;
}>): Promise<AiSupportConfig> {
  const updates: { key: string; value: string }[] = [];
  if (patch.enabled != null) {
    updates.push({ key: AI_SUPPORT_CONFIG_KEYS.enabled, value: patch.enabled ? "true" : "false" });
  }
  if (patch.welcome != null) {
    updates.push({ key: AI_SUPPORT_CONFIG_KEYS.welcome, value: patch.welcome.slice(0, 2000) });
  }
  if (patch.monthlyBudgetCents != null) {
    updates.push({
      key: AI_SUPPORT_CONFIG_KEYS.monthlyBudgetCents,
      value: String(Math.max(0, Math.floor(patch.monthlyBudgetCents))),
    });
  }
  if (patch.accountToolsEnabled != null) {
    updates.push({
      key: AI_SUPPORT_CONFIG_KEYS.accountToolsEnabled,
      value: patch.accountToolsEnabled ? "true" : "false",
    });
  }
  if (patch.rateLimitPerIp != null) {
    updates.push({
      key: AI_SUPPORT_CONFIG_KEYS.rateLimitPerIp,
      value: String(Math.max(5, Math.floor(patch.rateLimitPerIp))),
    });
  }
  if (patch.rateLimitPerUser != null) {
    updates.push({
      key: AI_SUPPORT_CONFIG_KEYS.rateLimitPerUser,
      value: String(Math.max(5, Math.floor(patch.rateLimitPerUser))),
    });
  }
  if (patch.alertEmail != null) {
    updates.push({ key: AI_SUPPORT_CONFIG_KEYS.alertEmail, value: patch.alertEmail.slice(0, 320) });
  }
  if (patch.model != null) {
    updates.push({
      key: AI_SUPPORT_CONFIG_KEYS.openaiModel,
      value: sanitizeOpenAiModel(patch.model),
    });
  }
  if (patch.clearApiKey) {
    updates.push({ key: AI_SUPPORT_CONFIG_KEYS.openaiApiKey, value: "" });
  } else if (patch.openaiApiKey != null) {
    const nextKey = patch.openaiApiKey.trim();
    if (nextKey && !looksLikeSecretPlaceholder(nextKey)) {
      updates.push({
        key: AI_SUPPORT_CONFIG_KEYS.openaiApiKey,
        value: sealPlatformConfigSecret(nextKey),
      });
    }
  }

  for (const row of updates) {
    if (row.key === AI_SUPPORT_CONFIG_KEYS.openaiApiKey && row.value === "") {
      await prisma.systemConfig.deleteMany({ where: { key: row.key } });
      continue;
    }
    await prisma.systemConfig.upsert({
      where: { key: row.key },
      create: { key: row.key, value: row.value },
      update: { value: row.value },
    });
  }

  invalidateAiSupportConfigCache();
  return getAiSupportConfig();
}
