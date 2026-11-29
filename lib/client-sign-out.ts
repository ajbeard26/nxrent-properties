/** Client-side keys that may hold profile/session UI state — clear on sign-out. */
const SIGN_OUT_STORAGE_KEYS = [
  "nxrent.admin.profileBar",
  "nxrent.owner.profileBar",
  "nxrent.tenant.profileBar",
] as const;

function clearClientAuthStorage() {
  if (typeof window === "undefined") return;
  for (const key of SIGN_OUT_STORAGE_KEYS) {
    try {
      window.sessionStorage.removeItem(key);
      window.localStorage.removeItem(key);
    } catch {
      // ignore private mode / blocked storage
    }
  }
}

type SignOutClientOptions = {
  /** Where to send the browser after cookies are cleared. `false` = stay on current page. */
  redirectTo?: string | false;
};

/** Clear cached profile UI and send the user to login when an API returns 401. */
export async function redirectOnUnauthorizedSession(redirectTo = "/login"): Promise<void> {
  await signOutClient({ redirectTo });
}

/**
 * End the browser session: invalidate server session, clear auth cookies, wipe local profile cache.
 */
export async function signOutClient(options: SignOutClientOptions = {}): Promise<void> {
  const { redirectTo = "/login" } = options;

  try {
    await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "include",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
  } catch {
    // Still clear client state and redirect — user intent is to leave.
  }

  clearClientAuthStorage();

  if (redirectTo !== false && typeof window !== "undefined") {
    window.location.replace(redirectTo);
  }
}
