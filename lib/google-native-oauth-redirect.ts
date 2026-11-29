/**
 * Redirect URI Google expects for native OAuth via expo-auth-session (Android/iOS standalone).
 * Must match an authorized redirect on the platform OAuth client in Google Cloud Console.
 */
export function googleOAuthNativeRedirectUri(oauthClientId: string): string | null {
  const prefix = oauthClientId.replace(/\.apps\.googleusercontent\.com$/i, "").trim();
  if (!prefix) return null;
  return `com.googleusercontent.apps.${prefix}:/oauthredirect`;
}

/** Platform OAuth client id must differ from the web client id. */
export function isDistinctGooglePlatformClientId(webClientId: string, platformClientId: string): boolean {
  const web = webClientId.trim();
  const platform = platformClientId.trim();
  return Boolean(web && platform && web !== platform);
}
