import { appHref } from "@/lib/site-urls";

/** Defaults for admin “stay or renew” email to billing-suspended / no-plan owners. */
export const SUSPENDED_OWNER_OUTREACH_DEFAULTS = {
  subject: "Want to keep your NXrent workspace? Renew or let us know",
  body: `Your NXrent salon workspace is currently limited because billing is not current — either the plan lapsed or there is no active subscription on file.

If you want to stay on NXrent, renew from Billing in Settings. Access restores automatically once payment is current.

If you are wrapping up or do not plan to continue, reply to this email and we will help close things out cleanly.

We are happy to answer questions about plans, credits, or getting renters set up again.`,
  ctaLabel: "Open billing",
  ctaHref: appHref("/settings?tab=billing"),
} as const;
