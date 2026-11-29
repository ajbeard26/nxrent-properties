/** OAuth client ids accepted when verifying Google ID tokens (web + native). */
export function googleOAuthClientAudiences(): string[] {
  const raw = [
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_IOS_CLIENT_ID,
    process.env.GOOGLE_ANDROID_CLIENT_ID,
  ]
    .map((s) => s?.trim())
    .filter((s): s is string => Boolean(s));
  return [...new Set(raw)];
}

export function googleOAuthWebClientId(): string | null {
  const id = process.env.GOOGLE_CLIENT_ID?.trim();
  return id || null;
}
