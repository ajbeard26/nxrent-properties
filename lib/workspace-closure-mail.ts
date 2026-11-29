import { closureReasonLabel } from "@/lib/workspace-closure-policy";
const html = (text: string) => text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
export function buildWorkspaceClosureMail(record: {
  id: string; ownerId: string; workspaceName: string; ownerName: string | null; ownerEmail: string | null;
  previousPlan: string; subscriptionStatus: string | null; reason: string; otherReason: string | null; feedback: string | null;
  closedAt: Date | null; outstandingBalances: unknown; retentionReviewAt: Date; status?: string;
}, origin: string) {
  const url = new URL(`/admin/workspaces/closures?record=${encodeURIComponent(record.id)}`, origin).href;
  const text = ["A workspace owner has closed their NXRENT Workspace.", "", `Owner Name: ${record.ownerName || "—"}`,
    `Owner Email: ${record.ownerEmail || "—"}`, `Workspace Name: ${record.workspaceName}`, `Workspace ID: ${record.ownerId}`,
    `Previous Plan: ${record.previousPlan}`, `Subscription Status: ${record.subscriptionStatus || "canceled"}`,
    `Closure Date: ${record.closedAt?.toISOString() || "—"}`, "", `Reason for Leaving: ${closureReasonLabel(record.reason)}`,
    record.otherReason || "", `Additional Feedback: ${record.feedback || "None provided"}`, "",
    "Subscription cancellation: verified; no additional renewal, catch-up charge or automatic refund.",
    `Outstanding balances (minor currency units): ${JSON.stringify(record.outstandingBalances ?? [])}`,
    "Final billing status: subscription canceled; existing invoices remain separately owed.",
    record.status === "deletion_pending" ? "Permanent deletion is pending verification; content is not yet confirmed deleted." : record.status === "deleted" ? "Permanent content deletion has been verified." : "Workspace data remains retained; reopening requires a new paid subscription.", `View Closure Details: ${url}`].join("\n");
  return { subject: `NXRENT Workspace Closed — ${record.workspaceName.replace(/[\r\n]/g, " ")}`,
    text, html: `<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto"><h1>Workspace closed</h1><p style="white-space:pre-wrap">${html(text)}</p><p><a href="${html(url)}">View Closure Details</a></p></div>` };
}
