/** Resolve salon owner from a renter row (suite → location or direct location). */
export function resolveTenantWorkspaceOwner<T>(tenant: {
  location?: { owner: T } | null;
  suite?: { location?: { owner: T } | null } | null;
}): T | null {
  return tenant.suite?.location?.owner ?? tenant.location?.owner ?? null;
}
