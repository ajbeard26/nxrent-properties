import { appHref } from "@/lib/site-urls";

export const INACTIVE_OWNER_DAYS_OPTIONS = [14, 30, 60, 90] as const;
export type InactiveOwnerDaysOption = (typeof INACTIVE_OWNER_DAYS_OPTIONS)[number];

export const DEFAULT_INACTIVE_OWNER_DAYS: InactiveOwnerDaysOption = 30;

export const INACTIVE_OWNER_OUTREACH_DEFAULTS = {
  subject: "Can we help you get more from NXrent?",
  body: `We noticed it has been a while since you signed in to NXrent.

We want to make sure your salon workspace is set up the way you need — renters onboarded, payments flowing, and your team comfortable using the portal.

If something is blocking you, reply to this email or open a support ticket. We are happy to walk through setup, answer billing questions, or hear what would make NXrent more useful for your business.

When you are ready, sign in below to pick up where you left off.`,
  ctaLabel: "Sign in to NXrent",
  ctaHref: appHref("/login"),
} as const;

export function inactiveOwnerCutoffDate(inactiveDays: number, now = new Date()): Date {
  const days = Math.max(1, Math.min(365, Math.floor(inactiveDays)));
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

/** Client-side filter for owner directory rows (`ownerUserLastSeenAt`). */
export function isOwnerInactiveByLastSeen(
  owner: { ownerUserLastSeenAt: string | null; accountActive: boolean; closureRequestedAt: string | null },
  inactiveDays: number,
  nowMs = Date.now(),
): boolean {
  if (owner.closureRequestedAt) return false;
  if (!owner.accountActive) return false;
  const cutoff = inactiveOwnerCutoffDate(inactiveDays, new Date(nowMs)).getTime();
  const lastSeen = owner.ownerUserLastSeenAt ? new Date(owner.ownerUserLastSeenAt).getTime() : null;
  if (lastSeen === null || !Number.isFinite(lastSeen)) return true;
  return lastSeen < cutoff;
}
