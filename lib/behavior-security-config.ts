import "server-only";
import { prisma } from "@/lib/prisma";
import {
  BEHAVIOR_SECURITY_CONFIG_KEY,
  BEHAVIOR_SECURITY_DEFAULTS,
} from "@/lib/behavior-security-defaults";

export { BEHAVIOR_SECURITY_CONFIG_KEY, BEHAVIOR_SECURITY_DEFAULTS } from "@/lib/behavior-security-defaults";

export type BehaviorSecurityConfig = {
  failedLoginAlertCounts: number[];
  failedThenSuccessWindowMinutes: number;
  firstDevicePrivilegedWindowMinutes: number;
  unusualHourStartLocal: number;
  unusualHourEndLocal: number;
  minSignInsForHourBaseline: number;
  eventRetentionDays: number;
};

function asInt(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

export async function getBehaviorSecurityConfig(): Promise<BehaviorSecurityConfig> {
  const row = await prisma.systemConfig.findUnique({
    where: { key: BEHAVIOR_SECURITY_CONFIG_KEY },
    select: { value: true },
  });
  let parsed: Record<string, unknown> = {};
  if (row?.value?.trim()) {
    try {
      parsed = JSON.parse(row.value) as Record<string, unknown>;
    } catch {
      parsed = {};
    }
  }

  const countsRaw = Array.isArray(parsed.failedLoginAlertCounts)
    ? parsed.failedLoginAlertCounts.map((n) => asInt(n, 0)).filter((n) => n > 0)
    : [...BEHAVIOR_SECURITY_DEFAULTS.failedLoginAlertCounts];

  return {
    failedLoginAlertCounts: countsRaw.length
      ? countsRaw
      : [...BEHAVIOR_SECURITY_DEFAULTS.failedLoginAlertCounts],
    failedThenSuccessWindowMinutes: asInt(
      parsed.failedThenSuccessWindowMinutes,
      BEHAVIOR_SECURITY_DEFAULTS.failedThenSuccessWindowMinutes,
    ),
    firstDevicePrivilegedWindowMinutes: asInt(
      parsed.firstDevicePrivilegedWindowMinutes,
      BEHAVIOR_SECURITY_DEFAULTS.firstDevicePrivilegedWindowMinutes,
    ),
    unusualHourStartLocal: asInt(
      parsed.unusualHourStartLocal,
      BEHAVIOR_SECURITY_DEFAULTS.unusualHourStartLocal,
    ),
    unusualHourEndLocal: asInt(
      parsed.unusualHourEndLocal,
      BEHAVIOR_SECURITY_DEFAULTS.unusualHourEndLocal,
    ),
    minSignInsForHourBaseline: asInt(
      parsed.minSignInsForHourBaseline,
      BEHAVIOR_SECURITY_DEFAULTS.minSignInsForHourBaseline,
    ),
    eventRetentionDays: asInt(
      parsed.eventRetentionDays,
      BEHAVIOR_SECURITY_DEFAULTS.eventRetentionDays,
    ),
  };
}
