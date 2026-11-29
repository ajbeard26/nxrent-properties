/** Returns true when a host injects `window.__NXRENT_NATIVE__` (legacy compact web shell hint). Capacitor was removed. */
export function isLegacyNativeWebShellHint(): boolean {
  if (typeof window === "undefined") return false;
  const hint = (window as Window & { __NXRENT_NATIVE__?: unknown }).__NXRENT_NATIVE__;
  if (hint === true) return true;
  if (typeof hint === "string" && hint.toLowerCase() === "true") return true;
  return false;
}
