/** Normalize ImapFlow / IMAP server errors for logs and cron JSON. */
export function formatImapError(err: unknown, context: string): string {
  if (err == null) return `${context}: unknown error`;

  if (!(err instanceof Error)) {
    return `${context}: ${String(err)}`;
  }

  const e = err as Error & {
    code?: string;
    response?: string;
    responseStatus?: string;
    responseText?: string;
    authenticationFailed?: boolean;
    serverResponseCode?: string;
    cause?: unknown;
  };

  const parts: string[] = [context];
  if (e.authenticationFailed) parts.push("authentication failed");
  if (e.responseStatus) parts.push(`IMAP ${e.responseStatus}`);
  if (e.responseText?.trim()) parts.push(e.responseText.trim());
  else if (e.response?.trim()) parts.push(e.response.trim());
  if (e.serverResponseCode) parts.push(`serverCode=${e.serverResponseCode}`);
  if (e.code && e.code !== e.message) parts.push(String(e.code));

  const msg = e.message?.trim();
  if (msg && !parts.some((p) => p.includes(msg))) parts.push(msg);

  if (e.cause instanceof Error && e.cause.message) {
    parts.push(`cause: ${e.cause.message}`);
  }

  return parts.join(" · ");
}
