/** Why a salon workspace was scheduled for closure. */
export type OwnerWorkspaceClosureReason = "OWNER_REQUESTED" | "ADMIN_CLOSE" | "INACTIVE_CLEANUP";

export function isInactiveCleanupClosure(reason: string | null | undefined): boolean {
  return reason === "INACTIVE_CLEANUP";
}
