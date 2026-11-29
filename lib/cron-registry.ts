/** Cron job metadata for Admin → Crons and /api/admin/run-cron. Production runs via scripts/run-all-crons.sh. */

import type { CronCadence } from "@/lib/cron-schedule";

type CronCategory = "billing" | "comms" | "lifecycle" | "ops";

type CronDefinition = {
  slug: string;
  title: string;
  /** Short label for shell logs (run-all-crons.sh). */
  shellLabel: string;
  description: string;
  schedule: string;
  /** How the panel actually invokes the job. Defaults to the daily 06:00 bundle. */
  cadence?: CronCadence;
  category: CronCategory;
  /** High-impact or irreversible — confirm before manual run in admin. */
  sensitive?: boolean;
  /** Included in scripts/run-all-crons.sh (default true). */
  inDailyBundle?: boolean;
};

export const CRON_REGISTRY: CronDefinition[] = [
  {
    slug: "auto-monthly-invoices",
    title: "Auto Invoicing (rent)",
    shellLabel: "Auto Invoicing (rent)",
    description: "Generates eligible rent invoices and safely recovers recently missed schedule runs.",
    schedule: "Daily bundle · 06:00",
    category: "billing",
    sensitive: true,
  },
  {
    slug: "reconcile-stripe-payments",
    title: "Stripe & ACH sync",
    shellLabel: "Stripe & ACH sync",
    description:
      "Pulls live PaymentIntent status from owner-connected Stripe accounts, marks paid invoices when ACH settles, and cleans abandoned checkout rows.",
    schedule: "Every 5 min · payment recovery, plus daily bundle",
    cadence: "five-min",
    category: "billing",
  },
  {
    slug: "overdue",
    title: "Mark invoices overdue",
    shellLabel: "Mark invoices overdue",
    description: "Marks invoices OVERDUE after the owner's grace period; reverts premature rows.",
    schedule: "Daily bundle · 06:00",
    category: "billing",
  },
  {
    slug: "late-fees",
    title: "Auto late fees",
    shellLabel: "Auto late fees",
    description: "Applies configured late-fee charges to newly-overdue invoices.",
    schedule: "Daily bundle · 06:00",
    category: "billing",
    sensitive: true,
  },
  {
    slug: "autopay",
    title: "Autopay queue",
    shellLabel: "Autopay queue",
    description: "Processes pending autopay authorizations (Stripe ACH / card).",
    schedule: "Every 15 min when the autopay panel job is installed, plus daily bundle",
    cadence: "fifteen-min",
    category: "billing",
    sensitive: true,
  },
  {
    slug: "dunning",
    title: "Dunning reminders",
    shellLabel: "Dunning reminders",
    description: "Sends pre-due and overdue payment reminder emails to renters. A missed day sends once on the next run.",
    schedule: "Daily bundle · 06:00",
    category: "billing",
  },
  {
    slug: "failed-payment-recovery",
    title: "Failed payment recovery",
    shellLabel: "Failed payment recovery",
    description:
      "Runs staged renter follow-up after a payment fails. The first recovery message is due after 15 minutes; owner-plan billing grace is separate.",
    schedule: "Every 5 min · payment recovery, plus daily bundle",
    cadence: "five-min",
    category: "billing",
  },
  {
    slug: "reconcile-billing-standing",
    title: "Reconcile billing standing",
    shellLabel: "Reconcile billing standing",
    description:
      "Reconciles owner SaaS invoices, retries at 12 hours, holds after failed retry, suspends at day 5 and cancels at day 14 from original failure. Legacy non-Stripe plans retain calendar billing rules.",
    schedule: "Every 15 min · billing standing, plus daily bundle",
    cadence: "fifteen-min",
    category: "billing",
    sensitive: true,
  },
  {
    slug: "payment-hold-escalate",
    title: "Payment-hold escalate",
    shellLabel: "Payment-hold escalate",
    description:
      "Legacy non-Stripe holds only. Stripe-backed owner subscriptions use the centralized lifecycle in Reconcile billing standing.",
    schedule: "Every 15 min · billing standing, plus daily bundle",
    cadence: "fifteen-min",
    category: "billing",
    sensitive: true,
  },
  {
    slug: "ambassador-commissions",
    title: "Ambassador commissions",
    shellLabel: "Ambassador commissions",
    description:
      "Promotes held ambassador commissions, posts monthly referral earnings, and on the configured processing day creates eligible ACH/check payouts for admin approval.",
    schedule: "Daily bundle · 06:00",
    category: "billing",
    sensitive: true,
  },
  {
    slug: "owner-subscription-due-reminders",
    title: "Plan renewal notices",
    shellLabel: "Plan renewal pre-due notices",
    description:
      "Emails workspace owners before their NXRENT plan subscription renews (timing configurable under Billing → Plans).",
    schedule: "Daily bundle · 06:00",
    category: "comms",
  },
  {
    slug: "trial-reminders",
    title: "Trial reminders",
    shellLabel: "Billing trial reminders",
    description: "Sends 3-day and 1-day billing-trial expiry reminder emails to workspace owners.",
    schedule: "Daily bundle · 06:00",
    category: "comms",
  },
  {
    slug: "trial-setup-nudges",
    title: "Trial setup nudges",
    shellLabel: "Trial setup nudges",
    description:
      "Emails trialing owners on day 3 and day 6 when they still have no suites or no payment processor.",
    schedule: "Daily bundle · 06:00",
    category: "comms",
  },
  {
    slug: "weekly-digest",
    title: "Weekly digest",
    shellLabel: "Owner weekly digest",
    description: "Sends weekly activity digest emails to Growth+ workspace owners.",
    schedule: "Daily bundle · at most once per 6.5 days",
    category: "comms",
  },
  {
    slug: "lease-renewal-prompts",
    title: "Lease renewal prompts",
    shellLabel: "Lease renewal prompts",
    description: "Sends in-app and email prompts to owners for leases expiring within their renewal window.",
    schedule: "Daily bundle · 06:00",
    category: "comms",
  },
  {
    slug: "agreement-sign-reminders",
    title: "Agreement signature reminders",
    shellLabel: "Agreement signature reminders",
    description:
      "Expires overdue agreement envelopes and emails pending signers (day 2, then every 3 days, max 3) with a fresh signing link.",
    schedule: "Daily bundle · 06:00",
    category: "comms",
  },
  {
    slug: "nxrent-owner-anniversaries",
    title: "NXRENT owner anniversaries",
    shellLabel: "NXRENT owner anniversaries",
    description: "Sends anniversary thank-you emails to owners who joined 1+ years ago (UTC).",
    schedule: "Daily bundle · 06:00",
    category: "comms",
  },
  {
    slug: "renter-birthdays",
    title: "Renter milestone automation",
    shellLabel: "Renter milestone automation",
    description:
      "Owner alerts before/on renter birthdays; emails and portal notices to renters on birthdays and work anniversaries (Growth+).",
    schedule: "Daily bundle · 06:00",
    category: "comms",
  },
  {
    slug: "google-onboarding-nudge",
    title: "Google onboarding nudge",
    shellLabel: "Google onboarding nudge",
    description: "Nudges owners who have not yet connected Google Business after onboarding.",
    schedule: "Daily bundle · 06:00",
    category: "comms",
  },
  {
    slug: "waitlist-followups",
    title: "Waitlist follow-ups",
    shellLabel: "Waitlist follow-ups",
    description: "Reminds owners to follow up on prospects whose follow-up date has arrived.",
    schedule: "Daily bundle · 06:00",
    category: "comms",
  },
  {
    slug: "vacancy-auto-match",
    title: "Automatic vacancy matching",
    shellLabel: "Automatic vacancy matching",
    description: "Ranks eligible prospects against vacant suites and sends one opt-in match invitation per vacancy.",
    schedule: "Daily bundle · 06:00",
    category: "comms",
  },
  {
    slug: "prospect-follow-up",
    title: "Vacancy prospect follow-up",
    shellLabel: "Vacancy prospect follow-up",
    description:
      "Sends the automated multi-step follow-up sequence to waitlist prospects after a vacancy match invite.",
    schedule: "Daily bundle · 06:00",
    category: "comms",
  },
  {
    slug: "pending-tenant-transfers",
    title: "Apply pending renter transfers",
    shellLabel: "Pending renter transfers",
    description:
      "Applies scheduled location/suite transfers whose effective date has arrived, including rent proration.",
    schedule: "Daily bundle · 06:00",
    category: "ops",
  },
  {
    slug: "waitlist-tour-reminders",
    title: "Waitlist tour reminders",
    shellLabel: "Waitlist tour reminders",
    description: "Emails prospects ~24h before a scheduled tour and notifies the owner in-app.",
    schedule: "Every 15 min · billing standing, plus daily bundle",
    cadence: "fifteen-min",
    category: "comms",
  },
  {
    slug: "tour-no-show-recovery",
    title: "Tour no-show recovery",
    shellLabel: "Tour no-show recovery",
    description: "Flags missed tours and emails prospects a fresh self-service booking link.",
    schedule: "Daily bundle · 06:00",
    category: "comms",
  },
  {
    slug: "welcome-packets",
    title: "Welcome packets",
    shellLabel: "Welcome packets",
    description: "Sends delayed welcome packets to new renters after their first day.",
    schedule: "Daily bundle · 06:00",
    category: "comms",
  },
  {
    slug: "support-inbound-imap",
    title: "Support email (IMAP)",
    shellLabel: "Support email IMAP poll",
    description:
      "Reads unread mail from the support mailbox (Hostinger IMAP) and attaches replies to the matching support ticket. Run every 5 minutes via scripts/run-support-imap-poll.sh — not included in the daily run-all-crons bundle.",
    schedule: "Every 5 min · support IMAP poll",
    cadence: "five-min",
    category: "comms",
    inDailyBundle: false,
  },
  {
    slug: "coi-expiry-reminders",
    title: "COI / license / CE expiry",
    shellLabel: "Compliance expiry reminders",
    description:
      "Emails owners and renters when liability insurance (COI), professional licenses, or continuing-education documents expire or approach expiry.",
    schedule: "Daily bundle · 06:00",
    category: "comms",
  },
  {
    slug: "support-auto-close",
    title: "Support auto-close",
    shellLabel: "Support ticket auto-close",
    description:
      "Closes open tickets when the requester has not replied within 24 hours after the last staff message, and emails them that the ticket was closed.",
    schedule: "Every 15 min · billing standing, plus daily bundle",
    cadence: "fifteen-min",
    category: "comms",
  },
  {
    slug: "owner-lifecycle",
    title: "Owner lifecycle",
    shellLabel: "Owner lifecycle",
    description:
      "Processes permanent closure jobs and bounded former-customer/financial retention; snapshots remain for active workspaces and legacy closures only. Financially linked accounts cannot use the legacy purge path.",
    schedule: "Daily bundle · 06:00",
    category: "lifecycle",
    sensitive: true,
  },
  {
    slug: "flush-deferred-sms",
    title: "Flush deferred SMS",
    shellLabel: "Flush deferred SMS",
    description:
      "Sends reminder texts that were held during quiet hours (9pm–8am in the salon time zone). Does not start new charges.",
    schedule: "Every 5 min · payment recovery, plus daily bundle",
    cadence: "five-min",
    category: "comms",
  },
  {
    slug: "flush-property-notice-emails",
    title: "Flush Properties notice emails",
    shellLabel: "Properties notice emails",
    description:
      "Sends queued Properties tenant notice emails from verified workspace From addresses. Skips or pauses when Properties is disabled for the workspace.",
    schedule: "Every 5 min · payment recovery, plus daily bundle",
    cadence: "five-min",
    category: "comms",
  },
];

/** Jobs run by scripts/run-all-crons.sh — add new daily jobs here only. */
export const DAILY_CRON_BUNDLE = CRON_REGISTRY.filter((c) => c.inDailyBundle !== false);

const CRON_SLUGS = CRON_REGISTRY.map((c) => c.slug);

export const CRON_SLUG_SET = new Set(CRON_SLUGS);
