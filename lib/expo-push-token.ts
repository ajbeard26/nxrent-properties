/** Expo push token shape from `expo-notifications` (ExponentPushToken[...] or ExpoPushToken[...]). */
const EXPO_PUSH_TOKEN =
  /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_\-./+=]{8,400}\]$/;

function isValidExpoPushToken(raw: string): boolean {
  const t = raw.trim();
  if (!t || t.length > 400) return false;
  return EXPO_PUSH_TOKEN.test(t);
}

export function normalizeExpoPushToken(raw: string): string | null {
  const t = raw.trim();
  return isValidExpoPushToken(t) ? t : null;
}
