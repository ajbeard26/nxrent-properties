import "server-only";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import { createInAppNotificationAndPush } from "@/lib/notify-user-mobile";
import { isNotificationChannelEnabled } from "@/lib/notification-preference-check";
import type { EventTypeKey } from "@/lib/notification-preference-events";
import { safeInternalNextPath } from "@/lib/safe-internal-path";
import { getPropertiesPortalBaseUrl } from "@/lib/site-urls";

const APP_URL = (process.env.NEXT_PUBLIC_APP_URL || "https://nxrent.com").replace(/\/$/, "");
const PROPERTIES_PORTAL_URL = getPropertiesPortalBaseUrl().replace(/\/$/, "");

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function absoluteHref(href: string | null | undefined): string | null {
  const value = (href || "").trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) {
    // Email CTAs must stay on the app or Properties portal origin — never open-redirect.
    if (value === APP_URL || value.startsWith(`${APP_URL}/`)) return value;
    if (value === PROPERTIES_PORTAL_URL || value.startsWith(`${PROPERTIES_PORTAL_URL}/`)) return value;
    return null;
  }
  const safe = safeInternalNextPath(value.startsWith("/") ? value : `/${value}`);
  return safe ? `${APP_URL}${safe}` : null;
}

type InAppPayload = {
  title: string;
  body?: string | null;
  href?: string | null;
  /** Passed through to native push data for reliable deep links. */
  invoiceId?: string | null;
  tenantId?: string | null;
  kind?: string | null;
  /** Preference gate -- skips push if user opted out for this event type. */
  eventType?: EventTypeKey | null;
};

type EmailPayload = {
  subject: string;
  type: string;
  body: string;
  ctaLabel?: string;
  ctaHref?: string | null;
  /** Preference gate for transactional email (uses userId from input). */
  eventType?: EventTypeKey | null;
};

type NotifyDualDeliveryInput = {
  userId?: string | null;
  email?: string | null;
  name?: string | null;
  inApp?: InAppPayload;
  mail?: EmailPayload;
  /** When mail is sent, scope EmailLog to this salon owner (optional). */
  ownerId?: string | null;
};

export async function notifyDualDelivery(input: NotifyDualDeliveryInput): Promise<void> {
  const userId = input.userId?.trim() || null;
  let toEmail = input.email?.trim() || null;
  let toName = input.name?.trim() || null;

  if (userId && (!toEmail || !toName)) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, name: true, isActive: true },
    });
    if (user?.isActive) {
      toEmail = toEmail || user.email || null;
      toName = toName || user.name || null;
    }
  }

  if (input.inApp && userId) {
    await createInAppNotificationAndPush(userId, {
      title: input.inApp.title,
      body: input.inApp.body ?? null,
      href: input.inApp.href ?? null,
      invoiceId: input.inApp.invoiceId ?? null,
      tenantId: input.inApp.tenantId ?? null,
      kind: input.inApp.kind ?? null,
      eventType: input.inApp.eventType ?? null,
    });
  }

  if (input.mail && toEmail) {
    if (userId && input.mail.eventType) {
      const emailAllowed = await isNotificationChannelEnabled(userId, input.mail.eventType, "email");
      if (!emailAllowed) return;
    }
    const cta = absoluteHref(input.mail.ctaHref ?? input.inApp?.href);
    await sendEmail({
      ownerId: input.ownerId,
      to: toEmail,
      subject: input.mail.subject,
      type: input.mail.type,
      html: `
        <div style="font-family:Inter,Arial,sans-serif;line-height:1.6;color:#0f172a">
          <p style="margin:0 0 12px;">Hi ${escapeHtml(toName || "there")},</p>
          <p style="margin:0 0 16px;">${escapeHtml(input.mail.body)}</p>
          ${
            cta
              ? `<p style="margin:0;"><a href="${cta}" style="display:inline-block;padding:10px 14px;border-radius:10px;background:#111827;color:#fff;text-decoration:none;font-weight:600;">${escapeHtml(input.mail.ctaLabel || "Open dashboard")}</a></p>`
              : ""
          }
        </div>
      `,
    });
  }
}
