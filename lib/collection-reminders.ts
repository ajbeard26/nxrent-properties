/** Owner-initiated collection messages share this prefix (see invoices + late-fees copy). */
const COLLECTION_REMINDER_PREFIX = "collection follow-up";

/** Minimum time between collection reminders to the same renter (owner → tenant). */
export const COLLECTION_REMINDER_COOLDOWN_MS = 12 * 60 * 60 * 1000;

export type TenantContactMeta = {
  lastOwnerContactAt: string | null;
  lastCollectionReminderAt: string | null;
};

export function isCollectionReminderBody(body: string): boolean {
  return body.trim().toLowerCase().startsWith(COLLECTION_REMINDER_PREFIX);
}

/**
 * Build per-tenant contact timestamps from owner messages (newest-first order is best).
 * Matches `/api/invoices/list` semantics for queue/history UI.
 */
export function aggregateTenantContactFromMessages(
  messages: Array<{ tenantId: string; createdAt: Date; body: string }>,
): Record<string, TenantContactMeta> {
  const tenantContactById = Object.create(null) as Record<string, TenantContactMeta>;
  for (const msg of messages) {
    const key = msg.tenantId;
    if (!tenantContactById[key]) {
      tenantContactById[key] = { lastOwnerContactAt: null, lastCollectionReminderAt: null };
    }
    if (!tenantContactById[key].lastOwnerContactAt) {
      tenantContactById[key].lastOwnerContactAt = msg.createdAt.toISOString();
    }
    if (
      !tenantContactById[key].lastCollectionReminderAt &&
      isCollectionReminderBody(msg.body)
    ) {
      tenantContactById[key].lastCollectionReminderAt = msg.createdAt.toISOString();
    }
  }
  return tenantContactById;
}

export function collectionReminderCooldownRemainingMs(lastReminderIso: string | null | undefined): number {
  if (!lastReminderIso) return 0;
  const t = new Date(lastReminderIso).getTime();
  if (!Number.isFinite(t)) return 0;
  const elapsed = Date.now() - t;
  const rem = COLLECTION_REMINDER_COOLDOWN_MS - elapsed;
  return rem > 0 ? rem : 0;
}

/** Short label for tooltips, e.g. "11h" or "45m". */
export function formatReminderCooldownShort(ms: number): string {
  if (ms <= 0) return "";
  const hours = Math.floor(ms / (60 * 60 * 1000));
  if (hours >= 1) return `${hours}h`;
  const mins = Math.max(1, Math.ceil(ms / (60 * 1000)));
  return `${mins}m`;
}
