import "server-only";

import { prisma } from "@/lib/prisma";
import {
  SALES_CALENDAR_URL_KEY,
  normalizeSalesCalendarUrl,
} from "@/lib/support-sales-lead";

/** Booking link for sales walkthroughs — stored in SystemConfig (admin-editable). */
export async function resolveSalesCalendarUrl(): Promise<string | null> {
  try {
    const row = await prisma.systemConfig.findUnique({
      where: { key: SALES_CALENDAR_URL_KEY },
      select: { value: true },
    });
    return normalizeSalesCalendarUrl(row?.value);
  } catch {
    return null;
  }
}

export async function saveSalesCalendarUrl(raw: string | null | undefined): Promise<string | null> {
  const normalized = normalizeSalesCalendarUrl(raw);
  if (!normalized) {
    await prisma.systemConfig.deleteMany({ where: { key: SALES_CALENDAR_URL_KEY } });
    return null;
  }
  await prisma.systemConfig.upsert({
    where: { key: SALES_CALENDAR_URL_KEY },
    create: { key: SALES_CALENDAR_URL_KEY, value: normalized },
    update: { value: normalized },
  });
  return normalized;
}
