export const DEFAULT_LEASE_EXPIRY_ALERT_DAYS = 7;
const MIN_LEASE_EXPIRY_ALERT_DAYS = 1;
const MAX_LEASE_EXPIRY_ALERT_DAYS = 180;

export function normalizeLeaseExpiryAlertDays(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_LEASE_EXPIRY_ALERT_DAYS;
  const rounded = Math.round(parsed);
  return Math.min(
    MAX_LEASE_EXPIRY_ALERT_DAYS,
    Math.max(MIN_LEASE_EXPIRY_ALERT_DAYS, rounded),
  );
}
