import { OWNER_WORKSPACE_BROWSER_PREFIXES } from "@/lib/post-login-home";

/**
 * Browser paths that require a logged-in session (edge proxy + bfcache reload guard).
 * Keep in sync with owner workspace prefixes + portal + admin.
 */
const PROTECTED_BROWSER_PREFIXES = [
  ...OWNER_WORKSPACE_BROWSER_PREFIXES,
  "/portal",
  "/admin",
] as const;

export function isProtectedBrowserPath(pathname: string): boolean {
  const clean = pathname.split("?")[0].replace(/\/$/, "") || "/";
  return PROTECTED_BROWSER_PREFIXES.some(
    (prefix) => clean === prefix || clean.startsWith(`${prefix}/`),
  );
}
