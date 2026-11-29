/** Virtual notification ids from `buildOwnerDigest` (not stored in `Notification`). Safe for client bundles. */
export function isDigestNotificationId(id: string): boolean {
  return id.startsWith("digest:");
}
