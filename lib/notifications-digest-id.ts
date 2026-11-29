/** Virtual notification ids from digest builders (not stored in `Notification`). Safe for client bundles. */
export function isDigestNotificationId(id: string): boolean {
  return id.startsWith("digest:");
}
