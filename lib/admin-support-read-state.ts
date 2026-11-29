const STORAGE_KEY = "nxrent.admin.support.readAt.v1";

type ReadMap = Record<string, string>;

function readMap(): ReadMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    return parsed as ReadMap;
  } catch {
    return {};
  }
}

function writeMap(map: ReadMap) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
}

export function markAdminSupportTicketRead(ticketId: string, at = new Date()) {
  const map = readMap();
  map[ticketId] = at.toISOString();
  writeMap(map);
}

function getAdminSupportTicketReadAt(ticketId: string): string | null {
  return readMap()[ticketId] ?? null;
}

/** Unread when ticket activity is newer than last staff open on this browser. */
export function isAdminSupportTicketUnread(ticket: {
  id: string;
  updatedAt: string;
  status: string;
  replies?: { authorRole: string; isInternal?: boolean; createdAt: string }[];
}): boolean {
  if (ticket.status === "RESOLVED") return false;
  const readAt = getAdminSupportTicketReadAt(ticket.id);
  const publicReplies = (ticket.replies || []).filter((reply) => !reply.isInternal);
  const lastPublic = publicReplies[publicReplies.length - 1];
  const activityAt = lastPublic?.createdAt || ticket.updatedAt;
  if (!readAt) {
    // Never opened: unread if customer owns the latest public activity (or no staff reply yet).
    return !lastPublic || lastPublic.authorRole !== "ADMIN";
  }
  return new Date(activityAt).getTime() > new Date(readAt).getTime();
}
