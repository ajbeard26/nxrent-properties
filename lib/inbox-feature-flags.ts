import "server-only";
import { prisma } from "@/lib/prisma";

/** Staged rollout for inbox channel filter chips (SMS / Renter / Unread…). Default on. */
const INBOX_CHANNEL_FILTERS_FLAG_KEY = "platform.inbox.channel_filters.enabled";

/** Staged rollout for work-order SMS update templates. Default on when plan allows. */
const INBOX_WO_SMS_TEMPLATES_FLAG_KEY = "platform.inbox.wo_sms_templates.enabled";

function envTruthy(name: string): boolean | null {
  const raw = process.env[name]?.trim().toLowerCase();
  if (!raw) return null;
  if (["1", "true", "yes", "on"].includes(raw)) return true;
  if (["0", "false", "no", "off"].includes(raw)) return false;
  return null;
}

async function flagEnabled(key: string, envName: string, defaultValue: boolean): Promise<boolean> {
  const fromEnv = envTruthy(envName);
  if (fromEnv != null) return fromEnv;
  try {
    const row = await prisma.systemConfig.findUnique({ where: { key }, select: { value: true } });
    if (!row) return defaultValue;
    const v = row.value.trim().toLowerCase();
    if (["1", "true", "yes", "on"].includes(v)) return true;
    if (["0", "false", "no", "off"].includes(v)) return false;
    return defaultValue;
  } catch {
    return defaultValue;
  }
}

export async function inboxChannelFiltersEnabled(): Promise<boolean> {
  return flagEnabled(INBOX_CHANNEL_FILTERS_FLAG_KEY, "NXRENT_INBOX_CHANNEL_FILTERS", true);
}

export async function inboxWoSmsTemplatesEnabled(): Promise<boolean> {
  return flagEnabled(INBOX_WO_SMS_TEMPLATES_FLAG_KEY, "NXRENT_INBOX_WO_SMS_TEMPLATES", true);
}
