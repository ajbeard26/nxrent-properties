import { prisma } from "@/lib/prisma";
import { sendExpoPushToUser } from "@/lib/send-expo-push";
import { isNotificationChannelEnabled } from "@/lib/notification-preference-check";
import type { EventTypeKey } from "@/lib/notification-preference-events";
import { safeInternalNextPath } from "@/lib/safe-internal-path";

/**
 * Single path for user-visible alerts: persists the same `Notification` row the web app reads,
 * then sends a best-effort Expo push so native stays in sync with the bell / notifications UI.
 *
 * Pass `eventType` to respect the user's push-notification preferences for that category.
 * If omitted the push always fires (use for system-level alerts with no preference key).
 */
export async function createInAppNotificationAndPush(
  userId: string,
  payload: {
    title: string;
    body: string | null;
    href?: string | null;
    /** Helps native deep links when href parsing is ambiguous. */
    invoiceId?: string | null;
    tenantId?: string | null;
    kind?: string | null;
    /** Preference gate -- maps to a `NotificationPreference.eventType` row. */
    eventType?: EventTypeKey | null;
    ownerId?: string | null;
  },
) {
  const inAppAllowed =
    !payload.eventType ||
    (await isNotificationChannelEnabled(userId, payload.eventType, "inApp"));

  const safeHref = safeInternalNextPath(payload.href?.trim() || null);

  if (inAppAllowed) {
    const tenant = payload.tenantId ? await prisma.tenant.findUnique({ where: { id: payload.tenantId }, select: { location: { select: { ownerId: true } } } }) : null;
    const invoice = !tenant && payload.invoiceId ? await prisma.invoice.findUnique({ where: { id: payload.invoiceId }, select: { tenant: { select: { location: { select: { ownerId: true } } } } } }) : null;
    const ownerId = payload.ownerId || tenant?.location.ownerId || invoice?.tenant.location.ownerId || null;
    await prisma.notification.create({
      data: {
        ownerId,
        userId,
        title: payload.title,
        body: payload.body,
        href: safeHref,
      },
    });
  }

  const kind = payload.kind?.trim() ?? "";
  const href = safeHref ?? "";

  if (payload.eventType) {
    const pushAllowed = await isNotificationChannelEnabled(userId, payload.eventType, "push");
    if (!pushAllowed) return;
  }

  const isPaymentAlert =
    kind.includes("cash") ||
    kind.includes("payment") ||
    kind.includes("invoice") ||
    href.includes("/invoices") ||
    href.includes("/portal/payments");
  const isMessageAlert = kind.includes("message") || href.includes("/messages");
  const isMaintenanceAlert =
    kind.includes("maintenance") || kind.includes("work_order") || href.includes("/maintenance");
  const channelId = isPaymentAlert
    ? "payments"
    : isMessageAlert
      ? "messages"
      : isMaintenanceAlert
        ? "maintenance"
        : "default";

  void sendExpoPushToUser(userId, {
    title: payload.title,
    body: payload.body || " ",
    channelId,
    data: {
      href: safeHref ?? "",
      invoiceId: payload.invoiceId?.trim() ?? "",
      tenantId: payload.tenantId?.trim() ?? "",
      kind,
    },
  });
}
