import { isInactiveCleanupClosure } from "@/lib/owner-workspace-closure-reason";

/** Admin directory copy for closed workspace (7-day grace, then purge). */
export function adminOwnerClosureStatusLabel(input: {
  closureRequestedAt: string | null;
  closureCanReactivate?: boolean;
  closureReason?: string | null;
}): string | null {
  if (!input.closureRequestedAt) return null;
  if (isInactiveCleanupClosure(input.closureReason)) {
    if (input.closureCanReactivate === false) return "Closed — inactive (purge pending)";
    return "Closed due to inactive";
  }
  if (input.closureCanReactivate === false) return "Closed — purge pending";
  return "Closed";
}

export function adminOwnerClosureSearchTerms(input: {
  closureRequestedAt: string | null;
  closureCanReactivate?: boolean;
  closureReason?: string | null;
}): string {
  const label = adminOwnerClosureStatusLabel(input);
  if (!label) return "";
  const inactiveExtra = isInactiveCleanupClosure(input.closureReason)
    ? " inactive cleanup closed due to inactive"
    : "";
  return `${label} closed closure scheduled deletion workspace close grace purge${inactiveExtra}`;
}
