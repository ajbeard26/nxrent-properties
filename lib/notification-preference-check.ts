import "server-only";
import { prisma } from "@/lib/prisma";
import type { EventTypeKey } from "@/lib/notification-preference-events";

export type NotificationChannel = "email" | "push" | "inApp" | "sms";

/** Returns true when the channel is enabled (default on when no saved row). Tenant SMS still requires profile opt-in. */
export async function isNotificationChannelEnabled(
  userId: string | null | undefined,
  eventType: EventTypeKey,
  channel: NotificationChannel,
): Promise<boolean> {
  const id = userId?.trim();
  if (!id) return true;

  const pref = await prisma.notificationPreference.findUnique({
    where: { userId_eventType: { userId: id, eventType } },
    select: { email: true, push: true, inApp: true, sms: true },
  });
  if (!pref) return true;
  return pref[channel] !== false;
}
