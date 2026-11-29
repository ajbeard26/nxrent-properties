import { appHref } from "@/lib/site-urls";
import { INACTIVE_OWNER_OUTREACH_DEFAULTS } from "@/lib/inactive-owner-outreach-shared";
import { NXRENT_ANDROID_PLAY_STORE_URL } from "@/lib/mobile-app-urls";
import { SUSPENDED_OWNER_OUTREACH_DEFAULTS } from "@/lib/suspended-owner-outreach-shared";

export type PlatformBroadcastTemplateId =
  | "custom"
  | "google_play"
  | "maintenance"
  | "policy_update"
  | "feature_launch"
  | "owner_re_engagement"
  | "owner_stay_renew";

export type PlatformBroadcastTemplate = {
  id: PlatformBroadcastTemplateId;
  label: string;
  description: string;
  subject: string;
  body: string;
  ctaLabel: string;
  ctaHref: string;
};

export const DEFAULT_PLATFORM_BROADCAST_TEMPLATE_ID: PlatformBroadcastTemplateId = "custom";

const GOOGLE_PLAY_BODY = `We just launched the NXrent mobile app on Google Play.

Sign in with the same email and password you use today — owner dashboard or renter portal. Pay invoices, read messages, and stay on top of your salon from your phone.

Tap the button below to install the app.`;

const PLATFORM_BROADCAST_TEMPLATES: readonly PlatformBroadcastTemplate[] = [
  {
    id: "custom",
    label: "Custom message",
    description: "Blank starting point — write your own subject, body, and optional button.",
    subject: "",
    body: "",
    ctaLabel: "",
    ctaHref: "",
  },
  {
    id: "owner_re_engagement",
    label: "Inactive owner check-in",
    description: "Ask salon owners who have not signed in recently how NXrent can help them get active. Best with Inactive audience.",
    subject: INACTIVE_OWNER_OUTREACH_DEFAULTS.subject,
    body: INACTIVE_OWNER_OUTREACH_DEFAULTS.body,
    ctaLabel: INACTIVE_OWNER_OUTREACH_DEFAULTS.ctaLabel,
    ctaHref: INACTIVE_OWNER_OUTREACH_DEFAULTS.ctaHref,
  },
  {
    id: "owner_stay_renew",
    label: "Stay or renew (suspended)",
    description: "Ask suspended / no-plan owners whether they want to renew or wrap up. Best with Suspended audience.",
    subject: SUSPENDED_OWNER_OUTREACH_DEFAULTS.subject,
    body: SUSPENDED_OWNER_OUTREACH_DEFAULTS.body,
    ctaLabel: SUSPENDED_OWNER_OUTREACH_DEFAULTS.ctaLabel,
    ctaHref: SUSPENDED_OWNER_OUTREACH_DEFAULTS.ctaHref,
  },
  {
    id: "google_play",
    label: "Google Play app launch",
    description: "Announce the NXrent Android app on Google Play.",
    subject: "The NXrent app is now on Google Play",
    body: GOOGLE_PLAY_BODY,
    ctaLabel: "Get it on Google Play",
    ctaHref: NXRENT_ANDROID_PLAY_STORE_URL,
  },
  {
    id: "feature_launch",
    label: "New feature",
    description: "Highlight a product update or new capability.",
    subject: "New on NXrent — {{feature name}}",
    body: `We added something new to NXrent that we think you'll like.

Describe the feature here — what it does and why it matters for owners or renters.

Sign in to try it when you're ready.`,
    ctaLabel: "Open NXrent",
    ctaHref: appHref("/login"),
  },
  {
    id: "maintenance",
    label: "Scheduled maintenance",
    description: "Warn users about planned downtime or degraded service.",
    subject: "NXrent maintenance on {{date}}",
    body: `We will perform scheduled maintenance on NXrent.

When: {{date and time}} (your local time may vary)
Impact: {{brief impact — e.g. portal unavailable for ~30 minutes}}

We will send another note when everything is back to normal. Thank you for your patience.`,
    ctaLabel: "",
    ctaHref: "",
  },
  {
    id: "policy_update",
    label: "Policy or terms update",
    description: "Notify users about terms, privacy, or billing policy changes.",
    subject: "Important update to NXrent policies",
    body: `We updated our {{policy name — e.g. Terms of Service or Privacy Policy}}.

What changed: {{one or two sentences}}

The updated policy is effective {{date}}. Continued use of NXrent after that date means you accept the changes.

Read the full policy at the link below or contact support if you have questions.`,
    ctaLabel: "View policy",
    ctaHref: appHref("/terms"),
  },
] as const;

export function getPlatformBroadcastTemplate(
  id: string,
): PlatformBroadcastTemplate | undefined {
  return PLATFORM_BROADCAST_TEMPLATES.find((t) => t.id === id);
}

export function listPlatformBroadcastTemplateSummaries(): Array<{
  id: PlatformBroadcastTemplateId;
  label: string;
  description: string;
}> {
  return PLATFORM_BROADCAST_TEMPLATES.map(({ id, label, description }) => ({
    id,
    label,
    description,
  }));
}
