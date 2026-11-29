import "server-only";

import { redirect } from "next/navigation";
import { canAccessOwnerWorkspaceBrowser } from "@/lib/owner-workspace-browser-access";
import { getSessionUser } from "@/lib/session";

/** Server guard for owner-workspace pages that are not behind a dedicated layout. */
export async function requireOwnerWorkspacePage(opts?: { loginNext?: string }) {
  const user = await getSessionUser();
  if (!user) {
    redirect(opts?.loginNext ? `/login?next=${encodeURIComponent(opts.loginNext)}` : "/login");
  }
  if (user.role === "ADMIN") {
    redirect("/admin");
  }
  const allowed = await canAccessOwnerWorkspaceBrowser(user);
  if (!allowed) {
    if (user.role === "TENANT") redirect("/portal");
    redirect("/login");
  }
  return user;
}
