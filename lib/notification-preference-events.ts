/** Canonical notification preference event keys (API + any UI that mirrors this list). */

type NotificationAudience = "owner" | "tenant";

/** transactional = real-time alerts; digest = scheduled summaries; collections = payment reminders */
export type NotificationCategory = "transactional" | "digest" | "collections";

type NotificationEventType = {
  key: string;
  label: string;
  group: string;
  audience: NotificationAudience;
  category: NotificationCategory;
  /** Hide push/in-app columns when email is the only delivery path for this type. */
  emailOnly?: boolean;
  /** Show the SMS preference column (rent reminders / renter messaging). */
  sms?: boolean;
};

const NOTIFICATION_EVENT_TYPES = [
  // ── Owner ─────────────────────────────────────────────────────────────────
  { key: "invoice.created", label: "New invoice created", group: "Billing", audience: "owner", category: "transactional" },
  { key: "payment.received", label: "Payment received", group: "Billing", audience: "owner", category: "transactional" },
  { key: "invoice.overdue", label: "Invoice overdue", group: "Billing", audience: "owner", category: "transactional" },
  { key: "autopay.failed", label: "Autopay failed", group: "Billing", audience: "owner", category: "transactional" },
  { key: "deposit.received", label: "Security deposit received", group: "Billing", audience: "owner", category: "transactional" },
  { key: "maintenance.new_request", label: "New maintenance request", group: "Maintenance", audience: "owner", category: "transactional" },
  { key: "maintenance.status_changed", label: "Work order status changed", group: "Maintenance", audience: "owner", category: "transactional" },
  { key: "message.new", label: "New message from renter", group: "Messages", audience: "owner", category: "transactional" },
  { key: "lease.signed", label: "Lease signed", group: "Lease", audience: "owner", category: "transactional" },
  { key: "lease.expiring", label: "Lease expiring soon", group: "Lease", audience: "owner", category: "transactional" },
  { key: "renter.joined", label: "New renter added", group: "Renters", audience: "owner", category: "transactional" },
  { key: "renter.portal_activated", label: "Renter portal activated", group: "Renters", audience: "owner", category: "transactional" },
  {
    key: "owner.weekly_digest",
    label: "Weekly portfolio summary email",
    group: "Digests",
    audience: "owner",
    category: "digest",
    emailOnly: true,
  },

  // ── Renter ────────────────────────────────────────────────────────────────
  { key: "invoice.new", label: "New invoice issued", group: "Billing", audience: "tenant", category: "transactional" },
  { key: "payment.confirmation", label: "Payment confirmation", group: "Billing", audience: "tenant", category: "transactional", sms: true },
  {
    key: "invoice.due_reminder",
    label: "Payment due soon reminders",
    group: "Billing",
    audience: "tenant",
    category: "collections",
    sms: true,
  },
  {
    key: "invoice.overdue_notice",
    label: "Overdue payment reminders",
    group: "Billing",
    audience: "tenant",
    category: "collections",
    sms: true,
  },
  { key: "tenant.autopay.failed", label: "Autopay failed", group: "Billing", audience: "tenant", category: "transactional" },
  { key: "tenant.maintenance.status_changed", label: "Work order updates", group: "Maintenance", audience: "tenant", category: "transactional" },
  {
    key: "tenant.maintenance.sms_update",
    label: "Work order SMS updates",
    group: "Maintenance",
    audience: "tenant",
    category: "transactional",
    sms: true,
  },
  { key: "tenant.message.new", label: "New message from landlord", group: "Messages", audience: "tenant", category: "transactional", sms: true },
  { key: "tenant.lease.expiring", label: "Lease expiring soon", group: "Lease", audience: "tenant", category: "transactional" },
  {
    key: "tenant.agreement.signature_requested",
    label: "Agreement signature requests",
    group: "Lease",
    audience: "tenant",
    category: "transactional",
    sms: true,
  },
  {
    key: "tenant.agreement.completed",
    label: "Agreement fully signed",
    group: "Lease",
    audience: "tenant",
    category: "transactional",
    sms: true,
  },
  {
    key: "tenant.agreement.declined",
    label: "Agreement declined",
    group: "Lease",
    audience: "tenant",
    category: "transactional",
    sms: true,
  },
  {
    key: "tenant.agreement.canceled",
    label: "Agreement canceled",
    group: "Lease",
    audience: "tenant",
    category: "transactional",
    sms: true,
  },
  {
    key: "welcome.packet",
    label: "Welcome packet email",
    group: "Move-in",
    audience: "tenant",
    category: "transactional",
    emailOnly: true,
  },
] as const satisfies readonly NotificationEventType[];

export type EventTypeKey = (typeof NOTIFICATION_EVENT_TYPES)[number]["key"];

function notificationAudienceForRole(role: string | null | undefined): NotificationAudience | null {
  if (role === "OWNER") return "owner";
  if (role === "TENANT") return "tenant";
  return null;
}

function eventTypesForAudience(audience: NotificationAudience): NotificationEventType[] {
  return NOTIFICATION_EVENT_TYPES.filter((e) => e.audience === audience);
}

export function eventTypesForRole(role: string | null | undefined): NotificationEventType[] {
  const audience = notificationAudienceForRole(role);
  if (!audience) return [...NOTIFICATION_EVENT_TYPES];
  return eventTypesForAudience(audience);
}

/** UI section order for preference tables */
export const NOTIFICATION_CATEGORY_ORDER: NotificationCategory[] = [
  "transactional",
  "collections",
  "digest",
];

export const NOTIFICATION_CATEGORY_LABELS: Record<NotificationCategory, string> = {
  transactional: "Real-time alerts",
  collections: "Payment reminders",
  digest: "Email digests",
};
