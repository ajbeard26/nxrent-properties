/** Compare JWT `sv` claim to `User.sessionVersion` (no dependency on `lib/auth` for Turbopack graph stability). */
export function tokenMatchesUserSession(
  tokenPayload: { userId: string; sessionVersion: number },
  user: { sessionVersion: number } | null | undefined,
): boolean {
  return !!user && user.sessionVersion === tokenPayload.sessionVersion;
}
