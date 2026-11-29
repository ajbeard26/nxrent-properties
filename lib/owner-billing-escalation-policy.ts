import type { PrismaClient } from "@/generated/prisma/client";

/** Platform timing for owner NXRENT plan billing holds (systemConfig). */
const OWNER_BILLING_ESCALATION_KEYS = {
  hoursAfterDueForHold: "platform.owner_billing_escalation.hours_after_due_for_hold",
  legacyDaysAfterDueForHold: "platform.owner_billing_escalation.days_after_due_for_hold",
  daysOnHoldBeforeSuspend: "platform.owner_billing_escalation.days_on_hold_before_suspend",
} as const;

export type OwnerBillingEscalationPolicy = {
  configured: boolean;
  hoursAfterDueForHold: number;
  daysOnHoldBeforeSuspend: number;
};

const DEFAULTS: OwnerBillingEscalationPolicy = {
  configured: false,
  hoursAfterDueForHold: 12,
  daysOnHoldBeforeSuspend: 5,
};

const HOUR_MS = 60 * 60 * 1000;

function normalizeOwnerBillingEscalationValue(
  value: unknown,
  fallback: number,
  max = 30,
): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(max, Math.floor(n)));
}

export function normalizeOwnerBillingEscalationPolicy(
  input: Partial<OwnerBillingEscalationPolicy>,
): OwnerBillingEscalationPolicy {
  return {
    configured: true,
    hoursAfterDueForHold: normalizeOwnerBillingEscalationValue(
      input.hoursAfterDueForHold,
      DEFAULTS.hoursAfterDueForHold,
      168,
    ),
    daysOnHoldBeforeSuspend: normalizeOwnerBillingEscalationValue(
      input.daysOnHoldBeforeSuspend,
      DEFAULTS.daysOnHoldBeforeSuspend,
    ),
  };
}

export async function getOwnerBillingEscalationPolicy(
  prisma: PrismaClient,
): Promise<OwnerBillingEscalationPolicy> {
  const rows = await prisma.systemConfig.findMany({
    where: { key: { in: Object.values(OWNER_BILLING_ESCALATION_KEYS) } },
    select: { key: true, value: true },
  });
  if (rows.length === 0) return { ...DEFAULTS };
  const m = new Map(rows.map((r) => [r.key, r.value] as const));
  return {
    configured: true,
    hoursAfterDueForHold: normalizeOwnerBillingEscalationValue(
      m.get(OWNER_BILLING_ESCALATION_KEYS.hoursAfterDueForHold) ??
        (m.has(OWNER_BILLING_ESCALATION_KEYS.legacyDaysAfterDueForHold)
          ? Number(m.get(OWNER_BILLING_ESCALATION_KEYS.legacyDaysAfterDueForHold)) * 24
          : undefined),
      DEFAULTS.hoursAfterDueForHold,
      168,
    ),
    daysOnHoldBeforeSuspend: normalizeOwnerBillingEscalationValue(
      m.get(OWNER_BILLING_ESCALATION_KEYS.daysOnHoldBeforeSuspend),
      DEFAULTS.daysOnHoldBeforeSuspend,
    ),
  };
}

export async function saveOwnerBillingEscalationPolicy(
  prisma: PrismaClient,
  policy: OwnerBillingEscalationPolicy,
): Promise<OwnerBillingEscalationPolicy> {
  const normalized = normalizeOwnerBillingEscalationPolicy(policy);
  const upserts = [
    {
      key: OWNER_BILLING_ESCALATION_KEYS.hoursAfterDueForHold,
      value: String(normalized.hoursAfterDueForHold),
    },
    {
      key: OWNER_BILLING_ESCALATION_KEYS.daysOnHoldBeforeSuspend,
      value: String(normalized.daysOnHoldBeforeSuspend),
    },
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
  return normalized;
}

export function ownerBillingEscalationSummary(policy: OwnerBillingEscalationPolicy): string {
  const hold = policy.hoursAfterDueForHold;
  const suspend = policy.daysOnHoldBeforeSuspend;
  const holdLabel =
    hold === 0 ? "on the due date" : hold === 1 ? "1 hour after the due time" : `${hold} hours after the due time`;
  const suspendLabel =
    suspend === 1 ? "1 day on billing hold" : `${suspend} days on billing hold`;
  return `Billable owners with no payment move to billing hold ${holdLabel}, then suspend after ${suspendLabel} without payment.`;
}

export function ownerBillingHoldThresholdAt(
  dueAt: Date,
  hoursAfterDueForHold: number,
): Date {
  return new Date(dueAt.getTime() + hoursAfterDueForHold * HOUR_MS);
}

export function buildAutoSuspendAfterHoldNote(daysOnHoldBeforeSuspend: number): string {
  const label =
    daysOnHoldBeforeSuspend === 1 ? "1 day" : `${daysOnHoldBeforeSuspend} days`;
  return `Workspace automatically suspended after ${label} on billing hold with no payment received.`;
}
