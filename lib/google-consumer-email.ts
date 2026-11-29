/** Gmail / Googlemail addresses can use Google OAuth on the renter portal. */
export function isGoogleConsumerEmail(email: string): boolean {
  const domain = email.trim().toLowerCase().split("@")[1];
  return domain === "gmail.com" || domain === "googlemail.com";
}

export function shouldUseGooglePortalSignIn(email: string, manualPassword?: string | null): boolean {
  if (manualPassword?.trim()) return false;
  return isGoogleConsumerEmail(email);
}

/** Gmail dot/plus aliases and googlemail.com → gmail.com for matching owner-entered vs Google profile email. */
function canonicalGoogleEmail(email: string): string {
  const trimmed = email.trim().toLowerCase();
  const at = trimmed.lastIndexOf("@");
  if (at < 1) return trimmed;
  let local = trimmed.slice(0, at);
  let domain = trimmed.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain !== "gmail.com") return trimmed;
  local = local.split("+")[0].replace(/\./g, "");
  return `${local}@${domain}`;
}

/** True when two emails are the same account (exact match or Gmail alias). */
export function emailsMatchForGoogleAccount(storedEmail: string, inputEmail: string): boolean {
  const stored = storedEmail.trim().toLowerCase();
  const input = inputEmail.trim().toLowerCase();
  if (!stored || !input) return false;
  if (stored === input) return true;
  return canonicalGoogleEmail(stored) === canonicalGoogleEmail(input);
}

/** Distinct lower-case emails to try when resolving a Google profile to a portal login. */
export function googleEmailLookupVariants(email: string): string[] {
  const trimmed = email.trim().toLowerCase();
  if (!trimmed) return [];
  const out = new Set<string>([trimmed]);
  if (!isGoogleConsumerEmail(trimmed)) return [...out];
  const canonical = canonicalGoogleEmail(trimmed);
  out.add(canonical);
  const [local] = canonical.split("@");
  if (local) {
    out.add(`${local}@gmail.com`);
    out.add(`${local}@googlemail.com`);
  }
  return [...out];
}
