export function isPortalSuiteUnassigned(suiteName: string | null | undefined): boolean {
  const normalized = (suiteName ?? "").trim().toLowerCase();
  return !normalized || normalized === "unassigned";
}

export function portalSuiteMetaLabel(suiteName: string | null | undefined): string {
  return isPortalSuiteUnassigned(suiteName) ? "No workspace assigned" : (suiteName ?? "").trim();
}
