/** Compact relative labels for thread lists (sidebar, summaries). */
export function formatInboxListTime(iso: string | Date | null | undefined, now: Date = new Date()): string {
  if (iso == null) return "—";
  const t = typeof iso === "string" ? new Date(iso).getTime() : iso.getTime();
  if (Number.isNaN(t)) return "—";
  const diffMs = now.getTime() - t;
  if (diffMs < 0) return "Just now";
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;

  const msg = new Date(t);
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startMsg = new Date(msg.getFullYear(), msg.getMonth(), msg.getDate()).getTime();
  const dayDiff = Math.round((startToday - startMsg) / 86400000);

  if (dayDiff === 1) return "Yesterday";
  if (dayDiff === 0) {
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ago`;
  }
  if (dayDiff > 1 && dayDiff < 7) {
    return msg.toLocaleDateString(undefined, { weekday: "short" });
  }
  if (msg.getFullYear() === now.getFullYear()) {
    return msg.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }
  return msg.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

/** Compact labels for thread rows (e.g. "2m", "3h", "Wed") without trailing "ago". */
export function formatInboxThreadTimeShort(iso: string | Date | null | undefined, now: Date = new Date()): string {
  if (iso == null) return "—";
  const t = typeof iso === "string" ? new Date(iso).getTime() : iso.getTime();
  if (Number.isNaN(t)) return "—";
  const diffMs = now.getTime() - t;
  if (diffMs < 0) return "now";
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const msg = new Date(t);
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startMsg = new Date(msg.getFullYear(), msg.getMonth(), msg.getDate()).getTime();
  const dayDiff = Math.round((startToday - startMsg) / 86400000);
  if (dayDiff === 1) return "1d";
  if (dayDiff > 1 && dayDiff < 7) {
    return msg.toLocaleDateString(undefined, { weekday: "short" });
  }
  if (msg.getFullYear() === now.getFullYear()) {
    return msg.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }
  return msg.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "2-digit" });
}

/** Calendar heading between message groups (e.g. "Wednesday, Apr 16"). */
export function formatInboxDayDivider(iso: string | Date): string {
  const msg = typeof iso === "string" ? new Date(iso) : iso;
  if (Number.isNaN(msg.getTime())) return "";
  return msg.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
}

/** Time stamp inside a message bubble: clock today, richer labels for older. */
export function formatInboxMessageStamp(iso: string | Date | null | undefined, now: Date = new Date()): string {
  if (iso == null) return "—";
  const t = typeof iso === "string" ? new Date(iso).getTime() : iso.getTime();
  if (Number.isNaN(t)) return "—";
  const msg = new Date(t);
  const sameCalendarDay =
    msg.getFullYear() === now.getFullYear() &&
    msg.getMonth() === now.getMonth() &&
    msg.getDate() === now.getDate();
  if (sameCalendarDay) {
    return msg.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }
  return formatInboxListTime(iso, now);
}
