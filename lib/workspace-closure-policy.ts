export const VOLUNTARY_CLOSURE_REASON = "VOLUNTARY_OWNER_REQUESTED";
export const VOLUNTARY_CLOSURE_NOTE = "Voluntary workspace closure: ";
export const WORKSPACE_CLOSURE_REASONS = [
  ["too_expensive", "Too expensive"], ["missing_features", "Missing features I need"],
  ["difficult_to_use", "Difficult to use"], ["technical_problems", "Technical problems or bugs"],
  ["switching_platforms", "Switching to another platform"], ["no_longer_needed", "No longer need the service"],
  ["business_closing", "Closing my business"], ["support_experience", "Customer support experience"],
  ["testing", "Just testing NXRENT"], ["other", "Other reason"],
] as const;
export const WORKSPACE_CLOSURE_STATUSES = ["closure_pending", "closed", "reactivated", "deletion_pending", "deleted"] as const;
export function closureReasonLabel(reason: string) {
  return WORKSPACE_CLOSURE_REASONS.find(([id]) => id === reason)?.[1] ?? reason;
}
export function closureRetentionDays(raw: string | null | undefined) {
  const days = Number(raw);
  return Number.isInteger(days) && days >= 90 && days <= 3650 ? days : 90;
}
export function validateWorkspaceClosure(input: {
  reason?: unknown; feedback?: unknown; otherReason?: unknown; workspaceName?: unknown; acknowledged?: unknown;
}, actualName: string): string | null {
  if (input.acknowledged !== true) return "Acknowledge the closure consequences.";
  if (typeof input.workspaceName !== "string" || input.workspaceName.trim() !== actualName.trim()) return "Type the workspace name exactly to confirm closure.";
  if (!WORKSPACE_CLOSURE_REASONS.some(([id]) => id === input.reason)) return "Select a valid reason for leaving.";
  if (input.feedback != null && (typeof input.feedback !== "string" || input.feedback.length > 2000)) return "Feedback must contain at most 2,000 characters.";
  if (input.otherReason != null && (typeof input.otherReason !== "string" || input.otherReason.length > 500)) return "Other reason must contain at most 500 characters.";
  if (input.reason === "other" && (typeof input.otherReason !== "string" || !input.otherReason.trim())) return "Describe your other reason for leaving.";
  return null;
}
export function closureAlternative(reason: string) {
  if (reason === "too_expensive") return { title: "Find a plan that fits", description: "Review lower-priced plans and their features.", href: "/settings?tab=billing&section=plan", label: "Compare plans" };
  if (reason === "missing_features") return { title: "Tell us what is missing", description: "Send a feature request to our team.", href: "/support", label: "Request a feature" };
  if (reason === "technical_problems" || reason === "support_experience") return { title: "We can help", description: "Contact support if you would like help resolving the issue.", href: "/support", label: "Contact support" };
  if (reason === "difficult_to_use") return { title: "Explore help resources", description: "Find guidance for your workspace and daily tasks.", href: "/support", label: "Open help" };
  if (reason === "switching_platforms") return { title: "Take your records with you", description: "Download workspace records before access ends. Download original files separately.", href: "/api/settings/workspace-export", label: "Export data" };
  return null;
}
export function closureMayReactivate(input: { status: string; cancellationVerified: boolean; paid: boolean; providerStatus: string; previousSubscriptionId: string | null; newSubscriptionId: string; permanentDeletion: boolean }) {
  return input.status === "closed" && input.cancellationVerified && input.paid && input.providerStatus === "active" &&
    !!input.newSubscriptionId && input.newSubscriptionId !== input.previousSubscriptionId && !input.permanentDeletion;
}
/** Prevent spreadsheet formulas when exporting user-submitted strings. */
export function closureCsvCell(value: unknown) {
  const text = String(value ?? "");
  return `"${(/^[\s]*[=+@\-\t\r]/.test(text) ? "'" : "") + text.replaceAll('"', '""')}"`;
}
