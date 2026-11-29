import "server-only";
import dns from "node:dns/promises";
import { isDisposableEmail } from "disposable-email-domains-js";
import { prisma } from "@/lib/prisma";
import { isRateLimitHot } from "@/lib/rate-limit";
import {
  isTrustedMailDomain,
  parseSignupEmail,
  type ParsedSignupEmail,
} from "@/lib/signup-email-policy";

const UNDELIVERABLE =
  "That email address cannot receive mail. Use the inbox you actually check.";
const ALIAS_IN_USE =
  "An account already uses this inbox. Sign in instead of creating another one.";
const DEAD_HOLD_MS = 30 * 24 * 60 * 60 * 1000;

export function signupDeadEmailKey(email: string): string {
  return `signup-dead-email:${email}`;
}

export function signupDeadDomainKey(domain: string): string {
  return `signup-dead-domain:${domain}`;
}

export { DEAD_HOLD_MS, isTrustedMailDomain };

export type SignupEmailCheck =
  | { ok: true; email: string; domain: string; canonical: string }
  | { ok: false; error: string; code: string };

export class SignupEmailRejected extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "SignupEmailRejected";
    this.code = code;
  }
}

/** Maps a rejected signup to the `google_error` query code used on the register page. */
export function googleSignupRejectCode(err: unknown): string | null {
  if (!(err instanceof SignupEmailRejected)) return null;
  switch (err.code) {
    case "DISPOSABLE_EMAIL":
      return "disposable_email";
    case "RESERVED_EMAIL":
    case "UNDELIVERABLE_EMAIL":
      return "undeliverable_email";
    case "EMAIL_ALIAS_EXISTS":
      return "email_alias";
    case "DOMAIN_RATE_LIMITED":
      return "domain_limited";
    case "DNS_UNAVAILABLE":
      return "dns_unavailable";
    default:
      return "bad_email";
  }
}

function domainParents(domain: string): string[] {
  const parts = domain.split(".");
  const out: string[] = [];
  for (let i = 0; i < parts.length - 1; i++) out.push(parts.slice(i).join("."));
  return out;
}

function domainLooksDisposable(domain: string): boolean {
  try {
    return domainParents(domain).some((name) => isDisposableEmail(name) || isDisposableEmail(`check@${name}`));
  } catch {
    return false;
  }
}

async function domainHasMx(domain: string): Promise<"yes" | "no" | "unknown"> {
  try {
    const mx = await dns.resolveMx(domain);
    return Array.isArray(mx) && mx.some((row) => row.exchange && row.exchange !== ".") ? "yes" : "no";
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "ENOTFOUND" || code === "ENODATA" || code === "ENOENT" || code === "NXDOMAIN") return "no";
    return "unknown";
  }
}

/**
 * Another account already owns this mailbox via a plus-tag or Gmail dot variant.
 * An exact email match is ignored so a renter can still upgrade that same login.
 */
export async function findAliasedSignupAccount(rawEmail: string): Promise<boolean> {
  const parsed = parseSignupEmail(rawEmail);
  if (!parsed.ok) return false;
  const { email, canonical } = parsed;
  const at = canonical.lastIndexOf("@");
  const local = canonical.slice(0, at);
  const domain = canonical.slice(at + 1);

  if (domain === "gmail.com") {
    const users = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM "User"
      WHERE lower(email) <> ${email}
        AND split_part(lower(email), '@', 2) IN ('gmail.com', 'googlemail.com')
        AND replace(split_part(split_part(lower(email), '@', 1), '+', 1), '.', '') = ${local}
      LIMIT 1
    `;
    if (users.length > 0) return true;
    const owners = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM "SalonOwner"
      WHERE lower(email) <> ${email}
        AND split_part(lower(email), '@', 2) IN ('gmail.com', 'googlemail.com')
        AND replace(split_part(split_part(lower(email), '@', 1), '+', 1), '.', '') = ${local}
      LIMIT 1
    `;
    return owners.length > 0;
  }

  const users = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM "User"
    WHERE lower(email) <> ${email}
      AND split_part(lower(email), '@', 2) = ${domain}
      AND split_part(split_part(lower(email), '@', 1), '+', 1) = ${local}
    LIMIT 1
  `;
  if (users.length > 0) return true;
  const owners = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM "SalonOwner"
    WHERE lower(email) <> ${email}
      AND split_part(lower(email), '@', 2) = ${domain}
      AND split_part(split_part(lower(email), '@', 1), '+', 1) = ${local}
    LIMIT 1
  `;
  return owners.length > 0;
}

export async function assertSignupEmailDeliverable(rawEmail: string): Promise<SignupEmailCheck> {
  const parsed: ParsedSignupEmail = parseSignupEmail(rawEmail);
  if (!parsed.ok) return parsed;
  const { email, domain, canonical } = parsed;

  if (domainLooksDisposable(domain)) {
    return {
      ok: false,
      error: "Temporary or disposable email addresses are not allowed. Use a permanent email.",
      code: "DISPOSABLE_EMAIL",
    };
  }

  if (await isRateLimitHot(signupDeadEmailKey(email))) {
    return { ok: false, error: UNDELIVERABLE, code: "UNDELIVERABLE_EMAIL" };
  }
  if (!isTrustedMailDomain(domain) && (await isRateLimitHot(signupDeadDomainKey(domain)))) {
    return { ok: false, error: UNDELIVERABLE, code: "UNDELIVERABLE_EMAIL" };
  }

  const mx = await domainHasMx(domain);
  if (mx === "no") {
    return { ok: false, error: UNDELIVERABLE, code: "UNDELIVERABLE_EMAIL" };
  }
  if (mx === "unknown") {
    return {
      ok: false,
      error: "We could not verify that email domain right now. Try again in a moment.",
      code: "DNS_UNAVAILABLE",
    };
  }

  if (await findAliasedSignupAccount(email)) {
    return { ok: false, error: ALIAS_IN_USE, code: "EMAIL_ALIAS_EXISTS" };
  }

  return { ok: true, email, domain, canonical };
}
