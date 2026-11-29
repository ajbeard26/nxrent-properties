import "server-only";

import { redirect } from "next/navigation";
import { getOwnerAccessContext } from "@/lib/owner-permissions";
import { canAccessOwnerWorkspaceBrowser } from "@/lib/owner-workspace-browser-access";
import { getPropertiesModuleEnabled } from "@/lib/properties-access";
import {
  isPropertiesPortalRequestHost,
  propertiesOwnerLoginPath,
} from "@/lib/properties-portal-host";
import { getSessionUser } from "@/lib/session";
import { propertiesPortalHref } from "@/lib/site-urls";

/**
 * Properties product pages: live on p.nxrent.com only.
 * Owners/staff may enter only when platform admin enabled Properties for the workspace.
 */
export async function requirePropertiesOwnerPage(opts?: { nextPath?: string }) {
  const nextPath = opts?.nextPath || "/properties";
  const onPortal = await isPropertiesPortalRequestHost();

  if (!onPortal) {
    redirect(propertiesPortalHref(nextPath));
  }

  const user = await getSessionUser();
  if (!user) {
    redirect(propertiesOwnerLoginPath(nextPath));
  }
  if (user.role === "ADMIN") {
    redirect(`${propertiesOwnerLoginPath(nextPath)}${nextPath ? "&" : "?"}error=admin`);
  }

  const allowed = await canAccessOwnerWorkspaceBrowser(user);
  if (!allowed) {
    redirect(propertiesOwnerLoginPath(nextPath));
  }

  const ctx = await getOwnerAccessContext(user);
  if (!ctx) {
    redirect(propertiesOwnerLoginPath(nextPath));
  }

  const enabled = await getPropertiesModuleEnabled(ctx.ownerId);
  if (!enabled) {
    redirect(`${propertiesOwnerLoginPath()}?error=module_disabled`);
  }

  return { user, ctx };
}
