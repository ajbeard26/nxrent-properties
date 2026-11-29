export const SUPPORT_SECTIONS = [
  ["inbox", "Inbox"], ["ai", "AI conversations"],
  ["knowledge", "Knowledge base"], ["settings", "AI settings"],
] as const;
export type SupportSection = typeof SUPPORT_SECTIONS[number][0];
export function resolveSupportSection(view?: string, conversation?: string): SupportSection {
  return SUPPORT_SECTIONS.some(([key]) => key === view) ? view as SupportSection : conversation ? "ai" : "inbox";
}
export function legacyAiSupportDestination(params: Record<string, string | string[] | undefined>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (typeof value === "string") query.set(key, value);
  const oldTab = query.get("tab") || query.get("view");
  query.set("view", oldTab === "kb" || oldTab === "knowledge" ? "knowledge" : oldTab === "settings" ? "settings" : "ai");
  query.delete("tab");
  return `/admin/support?${query}`;
}
export function supportInboxEmptyState(input: { focus: string; total: number; active: number; filtered: boolean }) {
  if (input.filtered) return { title: "No tickets match these filters", copy: "Try a different search or clear the extra filters.", action: "clear" as const };
  if (input.focus === "open" && input.active === 0 && input.total > 0) return { title: "You’re all caught up", copy: "There are no open tickets. Your resolved conversations are still available in the inbox history.", action: "resolved" as const };
  if (input.total === 0) return { title: "Your support inbox is ready", copy: "New tickets from owners, renters, leads, and AI escalations will appear here.", action: "none" as const };
  return { title: "No tickets in this view", copy: "Choose All to browse your support history, or switch to another work queue.", action: "all" as const };
}
