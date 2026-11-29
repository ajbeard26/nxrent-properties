import "server-only";
import { prisma } from "@/lib/prisma";

export type SmsProviderConfig = {
  enabled: boolean;
  telnyxApiKey: string;
  telnyxFromNumber: string;
  telnyxPublicKey: string;
  telnyxMessagingProfileId: string;
  twilioAccountSid: string;
  twilioAuthToken: string;
  twilioFromNumber: string;
};

const KEYS = {
  enabled: "sms_enabled",
  telnyxApiKey: "telnyx_api_key",
  telnyxFromNumber: "telnyx_from_number",
  telnyxPublicKey: "telnyx_public_key",
  telnyxMessagingProfileId: "telnyx_messaging_profile_id",
  twilioAccountSid: "twilio_account_sid",
  twilioAuthToken: "twilio_auth_token",
  twilioFromNumber: "twilio_from_number",
} as const;

const MASK = "••••••••";
const CACHE_MS = 15_000;
let cache: { value: SmsProviderConfig; exp: number } | null = null;

function envFallback(): SmsProviderConfig {
  return {
    enabled: false,
    telnyxApiKey: process.env.TELNYX_API_KEY?.trim() || "",
    telnyxFromNumber: process.env.TELNYX_FROM_NUMBER?.trim() || "",
    telnyxPublicKey: process.env.TELNYX_PUBLIC_KEY?.trim() || "",
    telnyxMessagingProfileId: process.env.TELNYX_MESSAGING_PROFILE_ID?.trim() || "",
    twilioAccountSid: process.env.TWILIO_ACCOUNT_SID?.trim() || "",
    twilioAuthToken: process.env.TWILIO_AUTH_TOKEN?.trim() || "",
    twilioFromNumber: process.env.TWILIO_FROM_NUMBER?.trim() || "",
  };
}

export function sanitizeMessagingProfileId(raw: string | null | undefined): string {
  const value = raw?.trim() ?? "";
  if (!value || value.toLowerCase() === "uuid") return "";
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
    ? value
    : "";
}

export function sanitizeTelnyxPublicKey(raw: string | null | undefined): string {
  const value = raw?.trim() ?? "";
  if (!value || value === MASK || value.toLowerCase() === "uuid") return "";
  if (value.includes("BEGIN PUBLIC KEY")) return value;
  return value.replace(/\s+/g, "");
}

export function hasTelnyxCredentials(cfg: SmsProviderConfig): boolean {
  return Boolean(cfg.telnyxApiKey.trim() && cfg.telnyxFromNumber.trim());
}

export function hasTwilioCredentials(cfg: SmsProviderConfig): boolean {
  return Boolean(cfg.twilioAccountSid.trim() && cfg.twilioAuthToken.trim() && cfg.twilioFromNumber.trim());
}

export function isTelnyxReady(cfg: SmsProviderConfig): boolean {
  return Boolean(cfg.enabled && hasTelnyxCredentials(cfg));
}

export function isTwilioReady(cfg: SmsProviderConfig): boolean {
  return Boolean(cfg.enabled && hasTwilioCredentials(cfg));
}

export function isSmsConfigReady(cfg: SmsProviderConfig): boolean {
  return isTelnyxReady(cfg) || isTwilioReady(cfg);
}

function invalidateSmsConfigCache() {
  cache = null;
}

export async function getSmsProviderConfig(): Promise<SmsProviderConfig> {
  if (cache && cache.exp > Date.now()) return cache.value;
  const fallback = envFallback();
  try {
    const rows = await prisma.systemConfig.findMany({
      where: { key: { in: Object.values(KEYS) } },
    });
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    const hasDbKeys = Object.keys(map).length > 0;
    const value: SmsProviderConfig = {
      enabled: hasDbKeys ? map[KEYS.enabled] === "true" : Boolean(fallback.telnyxApiKey || fallback.twilioAccountSid),
      telnyxApiKey: map[KEYS.telnyxApiKey] || fallback.telnyxApiKey,
      telnyxFromNumber: map[KEYS.telnyxFromNumber] || fallback.telnyxFromNumber,
      telnyxPublicKey: sanitizeTelnyxPublicKey(map[KEYS.telnyxPublicKey] || fallback.telnyxPublicKey),
      telnyxMessagingProfileId: sanitizeMessagingProfileId(
        map[KEYS.telnyxMessagingProfileId] || fallback.telnyxMessagingProfileId,
      ),
      twilioAccountSid: map[KEYS.twilioAccountSid] || fallback.twilioAccountSid,
      twilioAuthToken: map[KEYS.twilioAuthToken] || fallback.twilioAuthToken,
      twilioFromNumber: map[KEYS.twilioFromNumber] || fallback.twilioFromNumber,
    };
    cache = { value, exp: Date.now() + CACHE_MS };
    return value;
  } catch {
    cache = { value: fallback, exp: Date.now() + CACHE_MS };
    return fallback;
  }
}

export async function saveSmsProviderConfig(cfg: Partial<SmsProviderConfig>): Promise<void> {
  const pairs: Array<[string, string]> = [];
  if (cfg.enabled !== undefined) pairs.push([KEYS.enabled, cfg.enabled ? "true" : "false"]);
  if (cfg.telnyxApiKey !== undefined && cfg.telnyxApiKey !== MASK) pairs.push([KEYS.telnyxApiKey, cfg.telnyxApiKey.trim()]);
  if (cfg.telnyxFromNumber !== undefined) pairs.push([KEYS.telnyxFromNumber, cfg.telnyxFromNumber.trim()]);
  if (cfg.telnyxPublicKey !== undefined && cfg.telnyxPublicKey !== MASK) {
    pairs.push([KEYS.telnyxPublicKey, sanitizeTelnyxPublicKey(cfg.telnyxPublicKey)]);
  }
  if (cfg.telnyxMessagingProfileId !== undefined) {
    pairs.push([KEYS.telnyxMessagingProfileId, sanitizeMessagingProfileId(cfg.telnyxMessagingProfileId)]);
  }
  if (cfg.twilioAccountSid !== undefined && cfg.twilioAccountSid !== MASK) {
    pairs.push([KEYS.twilioAccountSid, cfg.twilioAccountSid.trim()]);
  }
  if (cfg.twilioAuthToken !== undefined && cfg.twilioAuthToken !== MASK) {
    pairs.push([KEYS.twilioAuthToken, cfg.twilioAuthToken.trim()]);
  }
  if (cfg.twilioFromNumber !== undefined) pairs.push([KEYS.twilioFromNumber, cfg.twilioFromNumber.trim()]);

  await Promise.all(
    pairs.map(([key, value]) =>
      prisma.systemConfig.upsert({
        where: { key },
        create: { key, value },
        update: { value },
      }),
    ),
  );
  invalidateSmsConfigCache();
}

export function maskSmsProviderConfig(cfg: SmsProviderConfig) {
  return {
    enabled: cfg.enabled,
    telnyxApiKey: cfg.telnyxApiKey ? MASK : "",
    telnyxFromNumber: cfg.telnyxFromNumber,
    telnyxPublicKey: cfg.telnyxPublicKey ? MASK : "",
    telnyxMessagingProfileId: cfg.telnyxMessagingProfileId,
    twilioAccountSid: cfg.twilioAccountSid ? MASK : "",
    twilioAuthToken: cfg.twilioAuthToken ? MASK : "",
    twilioFromNumber: cfg.twilioFromNumber,
    hasApiKey: Boolean(cfg.telnyxApiKey),
    hasPublicKey: Boolean(cfg.telnyxPublicKey),
    telnyxReady: isTelnyxReady(cfg),
    twilioReady: isTwilioReady(cfg),
  };
}
