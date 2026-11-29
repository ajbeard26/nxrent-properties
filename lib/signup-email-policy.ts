/**
 * Signup identity rules that do not touch the network.
 * Blocks documentation domains, throwaway inboxes, and alias tricks
 * (user+tag@ and Gmail dots) that would otherwise create many accounts for one mailbox.
 */

const BASIC_EMAIL_RE =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

/** RFC 2606 / RFC 6761 / IANA special-use names that must never receive production mail. */
const RESERVED_DOMAINS = new Set([
  "example.com",
  "example.net",
  "example.org",
  "example.edu",
  "example.invalid",
]);

const RESERVED_TLDS = new Set([
  "example",
  "invalid",
  "localhost",
  "test",
  "local",
  "internal",
  "intranet",
  "corp",
  "home",
  "lan",
  "onion",
  "arpa",
  "alt",
]);

/**
 * Placeholder / spam inboxes. ESPs reject several of these as RFC 2606-style
 * documentation hosts even though they look like real consumer domains.
 */
const PLACEHOLDER_DOMAINS = new Set([
  "email.com",
  "email.net",
  "email.org",
  "myemail.com",
  "my-email.com",
  "fakeemail.com",
  "fakemail.com",
  "noemail.com",
  "nowhere.com",
  "dummyemail.com",
  "placeholder.com",
  "sampleemail.com",
  "testemail.com",
  "testmail.com",
  "mailtest.com",
  "tempemail.com",
  "testdomain.com",
  "yourdomain.com",
  "yourname.com",
  "domain.com",
  "spam.com",
  "asdf.com",
  "qwerty.com",
]);

/** Free throwaway TLDs used almost only for fake signups. */
const ABUSE_TLDS = new Set(["tk", "ml", "ga", "cf", "gq"]);

/**
 * Extra throwaway domains. `disposable-email-domains-js` covers the long list;
 * this set catches common bypass hosts and their subdomains.
 */
const EXTRA_DISPOSABLE_DOMAINS = [
  "mailinator.com",
  "guerrillamail.com",
  "guerrillamailblock.com",
  "sharklasers.com",
  "yopmail.com",
  "yopmail.fr",
  "yopmail.net",
  "tempmail.com",
  "temp-mail.org",
  "10minutemail.com",
  "guerrillamail.info",
  "trashmail.com",
  "getnada.com",
  "maildrop.cc",
  "dispostable.com",
  "mailnesia.com",
  "spamgourmet.com",
  "inboxkitten.com",
  "moakt.com",
  "emailondeck.com",
];

/** High-volume consumer hosts. Custom domains stay on a tight signup cap. */
const TRUSTED_MAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "yahoo.com",
  "ymail.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "pm.me",
  "gmx.com",
  "gmx.net",
  "gmx.de",
  "web.de",
  "mail.com",
  "fastmail.com",
  "hey.com",
  "zoho.com",
]);

export type ParsedSignupEmail =
  | { ok: true; email: string; domain: string; canonical: string }
  | { ok: false; error: string; code: "INVALID_EMAIL" | "RESERVED_EMAIL" | "DISPOSABLE_EMAIL" };

export function isTrustedMailDomain(domain: string): boolean {
  return TRUSTED_MAIL_DOMAINS.has(domain.trim().toLowerCase());
}

export function isReservedEmailDomain(domain: string): boolean {
  const d = domain.trim().toLowerCase().replace(/\.$/, "");
  if (!d || RESERVED_DOMAINS.has(d) || PLACEHOLDER_DOMAINS.has(d)) return true;
  if (d.endsWith(".example.com") || d.endsWith(".example.net") || d.endsWith(".example.org")) return true;
  for (const blocked of PLACEHOLDER_DOMAINS) {
    if (d.endsWith(`.${blocked}`)) return true;
  }
  const labels = d.split(".");
  const tld = labels[labels.length - 1] ?? "";
  return RESERVED_TLDS.has(tld) || ABUSE_TLDS.has(tld);
}

export function isExtraDisposableDomain(domain: string): boolean {
  const d = domain.trim().toLowerCase();
  return EXTRA_DISPOSABLE_DOMAINS.some((blocked) => d === blocked || d.endsWith(`.${blocked}`));
}

/** Same mailbox after Gmail dot-folding and plus-tag stripping. */
export function canonicalSignupEmail(email: string): string {
  const normalized = email.trim().toLowerCase();
  const at = normalized.lastIndexOf("@");
  if (at < 1) return normalized;
  let local = normalized.slice(0, at);
  let domain = normalized.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  const plus = local.indexOf("+");
  if (plus >= 0) local = local.slice(0, plus);
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  return `${local}@${domain}`;
}

export function parseSignupEmail(rawEmail: string): ParsedSignupEmail {
  const email = String(rawEmail ?? "").trim().toLowerCase();
  if (!email || email.length > 254 || !BASIC_EMAIL_RE.test(email)) {
    return { ok: false, error: "Enter a valid email address.", code: "INVALID_EMAIL" };
  }
  const at = email.lastIndexOf("@");
  const domain = email.slice(at + 1);
  const local = email.slice(0, at);
  if (!domain || !local || domain.includes("..") || domain.startsWith(".") || domain.endsWith(".")) {
    return { ok: false, error: "Enter a valid email address.", code: "INVALID_EMAIL" };
  }
  if (isReservedEmailDomain(domain)) {
    return {
      ok: false,
      error: "That email domain cannot receive mail. Use the inbox you actually check.",
      code: "RESERVED_EMAIL",
    };
  }
  if (isExtraDisposableDomain(domain)) {
    return {
      ok: false,
      error: "Temporary or disposable email addresses are not allowed. Use a permanent email.",
      code: "DISPOSABLE_EMAIL",
    };
  }
  const canonical = canonicalSignupEmail(email);
  const canonLocal = canonical.slice(0, canonical.lastIndexOf("@"));
  if (!canonLocal) {
    return { ok: false, error: "Enter a valid email address.", code: "INVALID_EMAIL" };
  }
  return { ok: true, email, domain, canonical };
}

/** SMTP replies that mean the recipient domain or mailbox cannot take mail. */
export function smtpRejectsRecipient(message: string | undefined): boolean {
  const text = String(message ?? "");
  return /rfc\s*2606|reserved for documentation|cannot receive e-?mails?|recipient address rejected|user unknown|mailbox unavailable|no such user|unrouteable address|domain (?:does not|doesn't) (?:accept|exist)|nxdomain|550\s*5\.1\.1|554\s*5\.7\.1/i.test(
    text,
  );
}
