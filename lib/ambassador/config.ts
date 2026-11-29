import "server-only";
import { prisma } from "@/lib/prisma";
import {
  DEFAULT_AMBASSADOR_CONFIG,
  normalizeAmbassadorConfig,
  type AmbassadorProgramConfig,
} from "@/lib/ambassador/config-defaults";

export const AMBASSADOR_CONFIG_KEY = "platform.ambassador.program_config";
export {
  DEFAULT_AMBASSADOR_CONFIG,
  normalizeAmbassadorConfig,
  nextAmbassadorPayoutDate,
  type AmbassadorProgramConfig,
} from "@/lib/ambassador/config-defaults";

export async function getAmbassadorProgramConfig(): Promise<AmbassadorProgramConfig> {
  const row = await prisma.systemConfig.findUnique({ where: { key: AMBASSADOR_CONFIG_KEY } });
  if (!row?.value?.trim()) return { ...DEFAULT_AMBASSADOR_CONFIG };
  try {
    return normalizeAmbassadorConfig(JSON.parse(row.value));
  } catch {
    return { ...DEFAULT_AMBASSADOR_CONFIG };
  }
}

export async function saveAmbassadorProgramConfig(
  next: Partial<AmbassadorProgramConfig>,
): Promise<AmbassadorProgramConfig> {
  const current = await getAmbassadorProgramConfig();
  const merged = normalizeAmbassadorConfig({ ...current, ...next });
  await prisma.systemConfig.upsert({
    where: { key: AMBASSADOR_CONFIG_KEY },
    create: { key: AMBASSADOR_CONFIG_KEY, value: JSON.stringify(merged) },
    update: { value: JSON.stringify(merged) },
  });
  return merged;
}
