import { prisma } from "@/lib/prisma";

/** When enabled, tenant portal cannot start new online card/checkout payments. */
export const KILL_SWITCH_TENANT_ONLINE_CHECKOUT = "platform.kill_switch.tenant_online_checkout";

/** When enabled, scheduled autopay cron exits without charging. */
export const KILL_SWITCH_AUTOPAY = "platform.kill_switch.autopay_processing";

function parseTruthy(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const s = raw.trim().toLowerCase();
  return s === "1" || s === "true" || s === "yes" || s === "on";
}

async function isKillSwitchEnabled(key: string): Promise<boolean> {
  const row = await prisma.systemConfig.findUnique({ where: { key } });
  return parseTruthy(row?.value);
}

export async function isTenantOnlineCheckoutKillSwitchActive(): Promise<boolean> {
  return isKillSwitchEnabled(KILL_SWITCH_TENANT_ONLINE_CHECKOUT);
}

export async function isAutopayKillSwitchActive(): Promise<boolean> {
  return isKillSwitchEnabled(KILL_SWITCH_AUTOPAY);
}
