import "server-only";

import { propertiesPortalHref } from "@/lib/site-urls";

/** This deploy is Properties-only — always treat as the portal host. */
export async function isPropertiesPortalRequestHost(): Promise<boolean> {
  return true;
}

export function propertiesOwnerLoginPath(next?: string) {
  const base = "/p/owner/login";
  if (!next) return base;
  return `${base}?next=${encodeURIComponent(next)}`;
}

export function propertiesPortalAbsolute(path: string) {
  return propertiesPortalHref(path);
}
