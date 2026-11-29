/** Post-login home for each session role (browser redirects). */
export function resolveAuthenticatedHomePath(role: string | null | undefined): string {
  if (role === "TENANT") return "/portal";
  if (role === "ADMIN") return "/admin";
  return "/dashboard";
}

/** Browser paths for the salon owner workspace (not marketplace staff admin console). */
export const OWNER_WORKSPACE_BROWSER_PREFIXES = [
  "/dashboard",
  "/settings",
  "/tenants",
  "/invoices",
  "/maintenance",
  "/messages",
  "/locations",
  "/properties",
  "/reporting",
  "/contracts",
  "/tenants/contracts",
  "/agreements",
  "/referrals",
  "/team",
  "/onboarding",
  "/billing",
  "/late-fees",
  "/account-status",
  "/workspace-suspended",
  "/support",
  "/waitlist",
  "/documents",
  "/benefits",
  "/notifications",
  "/security-deposits",
  "/verify-email",
  "/setup",
] as const;

export function isOwnerWorkspaceBrowserPath(pathname: string): boolean {
  const clean = pathname.split("?")[0].replace(/\/$/, "") || "/";
  return OWNER_WORKSPACE_BROWSER_PREFIXES.some((prefix) => clean === prefix || clean.startsWith(`${prefix}/`));
}
