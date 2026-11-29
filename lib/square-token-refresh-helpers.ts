/** Refresh if the Square OAuth access token expires within this window. */
const SQUARE_TOKEN_REFRESH_SKEW_MS = 24 * 60 * 60 * 1000;

/** Pure helper — true when OAuth access token should be refreshed soon or is expired. */
export function squareTokenNeedsRefresh(
  expiresAt: Date | null | undefined,
  nowMs: number = Date.now(),
  skewMs: number = SQUARE_TOKEN_REFRESH_SKEW_MS,
): boolean {
  if (!expiresAt) return false;
  return expiresAt.getTime() - nowMs <= skewMs;
}
