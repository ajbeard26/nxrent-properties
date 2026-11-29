import type { PrismaClient } from "@/generated/prisma/client";

/** Platform settings for NXRENT plan renewal pre-due emails (stored in systemConfig). */
const OWNER_SUBSCRIPTION_REMINDER_KEYS = {
  enabled: "platform.owner_subscription_pre_due.enabled",
  daysBeforeDue: "platform.owner_subscription_pre_due.days_before",
  subject: "platform.owner_subscription_pre_due.subject",
  body: "platform.owner_subscription_pre_due.body",
} as const;

export type OwnerSubscriptionReminderPolicy = {
  configured: boolean;
  enabled: boolean;
  daysBeforeDue: number;
  subject: string | null;
  body: string | null;
};

const DEFAULTS: OwnerSubscriptionReminderPolicy = {
  configured: false,
  enabled: true,
  daysBeforeDue: 1,
  subject: null,
  body: null,
};

function parseBool(v: string | undefined, fallback: boolean) {
  if (v === "1" || v === "true") return true;
  if (v === "0" || v === "false") return false;
  return fallback;
}

function normalizeOwnerSubscriptionReminderDays(value: unknown, fallback = 3): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(14, Math.floor(n)));
}

export function normalizeOwnerSubscriptionReminderPolicy(
  input: Partial<OwnerSubscriptionReminderPolicy>,
): OwnerSubscriptionReminderPolicy {
  return {
    configured: true,
    enabled: input.enabled ?? DEFAULTS.enabled,
    daysBeforeDue: normalizeOwnerSubscriptionReminderDays(input.daysBeforeDue, DEFAULTS.daysBeforeDue),
    subject: input.subject?.trim() ? input.subject.trim().slice(0, 200) : null,
    body: input.body?.trim() ? input.body.trim().slice(0, 8000) : null,
  };
}

export async function getOwnerSubscriptionReminderPolicy(
  prisma: PrismaClient,
): Promise<OwnerSubscriptionReminderPolicy> {
  const rows = await prisma.systemConfig.findMany({
    where: { key: { in: Object.values(OWNER_SUBSCRIPTION_REMINDER_KEYS) } },
    select: { key: true, value: true },
  });
  if (rows.length === 0) return { ...DEFAULTS };
  const m = new Map(rows.map((r) => [r.key, r.value] as const));
  return {
    configured: true,
    enabled: parseBool(m.get(OWNER_SUBSCRIPTION_REMINDER_KEYS.enabled), DEFAULTS.enabled),
    daysBeforeDue: normalizeOwnerSubscriptionReminderDays(
      m.get(OWNER_SUBSCRIPTION_REMINDER_KEYS.daysBeforeDue),
      DEFAULTS.daysBeforeDue,
    ),
    subject: m.get(OWNER_SUBSCRIPTION_REMINDER_KEYS.subject)?.trim() || null,
    body: m.get(OWNER_SUBSCRIPTION_REMINDER_KEYS.body)?.trim() || null,
  };
}

export async function saveOwnerSubscriptionReminderPolicy(
  prisma: PrismaClient,
  policy: OwnerSubscriptionReminderPolicy,
): Promise<void> {
  const normalized = normalizeOwnerSubscriptionReminderPolicy(policy);
  const upserts = [
    { key: OWNER_SUBSCRIPTION_REMINDER_KEYS.enabled, value: normalized.enabled ? "1" : "0" },
    { key: OWNER_SUBSCRIPTION_REMINDER_KEYS.daysBeforeDue, value: String(normalized.daysBeforeDue) },
    { key: OWNER_SUBSCRIPTION_REMINDER_KEYS.subject, value: normalized.subject ?? "" },
    { key: OWNER_SUBSCRIPTION_REMINDER_KEYS.body, value: normalized.body ?? "" },
  ];
  await prisma.$transaction(
    upserts.map((row) =>
      prisma.systemConfig.upsert({
        where: { key: row.key },
        update: { value: row.value },
        create: { key: row.key, value: row.value },
      }),
    ),
  );
}

export function ownerSubscriptionReminderSummary(policy: OwnerSubscriptionReminderPolicy): string {
  if (!policy.enabled) return "Pre-due plan notices are off.";
  const d = policy.daysBeforeDue;
  if (d === 0) return "Email owners on the day their NXRENT plan renews.";
  if (d === 1) return "Email owners 1 day before their NXRENT plan renews.";
  return `Email owners ${d} days before their NXRENT plan renews.`;
}
