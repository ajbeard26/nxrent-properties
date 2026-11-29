/** Legacy/admin closures only. Voluntary permanent closures use WorkspaceClosureJob
 * and never permit reopening or snapshot restoration. */
export const OWNER_REACTIVATION_DAYS = 7;
/** Days after closure before live salon data is permanently deleted (matches grace window). */
export const OWNER_PURGE_DAYS = 7;
/** Rolling retention for NXRENT admin owner snapshots (cron + prune + restore UI). */
export const SNAPSHOT_RETENTION_DAYS = 90;
/**
 * When pruning, also keep the newest snapshot at least this many days older than
 * an owner's latest (roughly "2 days before delete" for purged workspaces).
 */
export const SNAPSHOT_PRE_DELETE_KEEP_DAYS = 2;

const DAY_MS = 24 * 60 * 60 * 1000;

const OWNER_REACTIVATION_MS = OWNER_REACTIVATION_DAYS * DAY_MS;
const OWNER_PURGE_MS = OWNER_PURGE_DAYS * DAY_MS;
export const SNAPSHOT_RETENTION_MS = SNAPSHOT_RETENTION_DAYS * DAY_MS;
export const SNAPSHOT_PRE_DELETE_KEEP_MS = SNAPSHOT_PRE_DELETE_KEEP_DAYS * DAY_MS;

export function reactivationDeadline(closureRequestedAt: Date): Date {
  return new Date(closureRequestedAt.getTime() + OWNER_REACTIVATION_MS);
}

export function scheduledPurgeAt(closureRequestedAt: Date): Date {
  return new Date(closureRequestedAt.getTime() + OWNER_PURGE_MS);
}

export function canReactivateClosure(closureRequestedAt: Date, now = new Date()): boolean {
  return now.getTime() <= reactivationDeadline(closureRequestedAt).getTime();
}

export function isEligibleForPurge(closureRequestedAt: Date, now = new Date()): boolean {
  return now.getTime() >= scheduledPurgeAt(closureRequestedAt).getTime();
}

/** True once closure is scheduled (owner/admin close) — stop billing holds, dunning, and other automated notices. */
export function isOwnerWorkspaceClosed(
  closureRequestedAt: Date | string | null | undefined,
): boolean {
  return closureRequestedAt != null && String(closureRequestedAt).length > 0;
}
