import type { OwnerWorkspaceClosureReason } from "@/lib/owner-workspace-closure-reason";

/** Browser confirm copy for admin-triggered workspace closure. */
export function adminWorkspaceClosureConfirmMessage(
  label: string,
  reason: OwnerWorkspaceClosureReason = "ADMIN_CLOSE",
): string {
  const inactiveLine =
    reason === "INACTIVE_CLEANUP"
      ? "• Marked closed due to inactivity (directory cleanup)\n"
      : "";
  return (
    `Close "${label}" now?\n\n` +
    inactiveLine +
    "• Snapshot saved for NXRENT (admins can restore up to 90 days)\n" +
    "• Owner, team, and renter portals turned off immediately\n" +
    "• Email sent: founding 50% off is lost for this email forever\n" +
    "• Current billing month still charged (no refund); renewals stop at period end\n" +
    "• Owner can reopen within 7 days from login\n" +
    "• Live data purged after 7 days"
  );
}
