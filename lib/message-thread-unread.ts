type LastMessageLike = {
  createdAt: Date;
  senderRole: "OWNER" | "TENANT" | string;
} | null;

/**
 * True when the latest message is from `fromRole` and is newer than the viewer's last read cursor.
 * Null `viewerLastReadAt` means never opened — still unread if the last message matches `fromRole`.
 */
export function threadHasUnreadForViewer(
  lastMessage: LastMessageLike,
  viewerLastReadAt: Date | null | undefined,
  fromRole: "OWNER" | "TENANT",
): boolean {
  if (!lastMessage || lastMessage.senderRole !== fromRole) return false;
  if (!viewerLastReadAt) return true;
  return lastMessage.createdAt.getTime() > viewerLastReadAt.getTime();
}
