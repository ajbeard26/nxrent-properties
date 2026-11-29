/**
 * Validates the in-app return URL for Google OAuth when finishing in the mobile browser.
 * Rejects http(s) to avoid open redirects to arbitrary websites.
 */
export function isAllowedNativeOAuthReturnUrl(urlStr: string): boolean {
  const raw = urlStr.trim();
  if (!raw || raw.length > 2048) return false;
  try {
    const u = new URL(raw);
    const p = u.protocol.toLowerCase();
    if (p === "http:" || p === "https:") return false;
    // Standalone custom scheme, Expo dev / Go, EAS `exp+slug:`, Android package scheme
    if (p === "nxrent:") return true;
    if (p === "exp:" || p === "exps:") return true;
    // Google native OAuth reverse client id scheme (expo-auth-session)
    if (p.startsWith("com.googleusercontent.apps.") && p.endsWith(":")) return true;
    // iOS bundle + legacy Android id; current Play package is com.nxrentos.mobile
    if (p === "com.nxrent.mobile:" || p === "com.nxrentos.mobile:") return true;
    if (p.startsWith("exp+") && p.endsWith(":")) return true;
    return false;
  } catch {
    return false;
  }
}
