import { googleOAuthAppOrigin } from "@/lib/site-urls";

/**
 * `redirect_uri` for Google OAuth must match an "Authorized redirect URI" in Google Cloud exactly
 * (scheme, host, port, path — no trailing slash).
 *
 * Defaults to `NEXT_PUBLIC_GOOGLE_OAUTH_APP_ORIGIN` or **https://nxrent.com** (not the request host),
 * so OAuth stays on the public app domain even when testing from localhost. Override fully with
 * `GOOGLE_OAUTH_REDIRECT_URI` (e.g. legacy `/api/auth/callback/google` — supported via route alias).
 */
export function resolveGoogleOAuthRedirectUri(_request?: Request): string {
  void _request;
  const explicit = process.env.GOOGLE_OAUTH_REDIRECT_URI?.trim();
  if (explicit) return explicit;

  return `${googleOAuthAppOrigin()}/api/auth/callback`;
}
