import { ImapFlow } from "imapflow";
import type { AddressObject, ParsedMail } from "mailparser";
import { simpleParser } from "mailparser";
import { getSmtpConfig } from "@/lib/email";
import { formatImapError } from "@/lib/imap-error";
import { resolveSupportImapEnv } from "@/lib/support-imap-env-file";
import { getSupportImapConfig, type SupportImapConfig } from "@/lib/support-imap-config";
import { processInboundSupportEmail, type InboundSupportEmailInput } from "@/lib/support-ticket-inbound";

type SupportImapPollResult = {
  ok: boolean;
  configured: boolean;
  scanned: number;
  processed: number;
  skipped: number;
  failed: number;
  markedSeen: number;
  errors: string[];
  /** Set when connect/select/search fails before any message is scanned. */
  phase?: "connect" | "mailbox" | "search";
  mailboxUnseen?: number;
  /** Present when NXRENT_SUPPORT_IMAP_DEBUG=1 (cron secret required to call API). */
  debug?: {
    host: string;
    port: number;
    user: string;
    passLength: number;
    mailbox: string;
    loginMethod?: string;
  };
};

function addressTexts(field: AddressObject | AddressObject[] | undefined): string[] {
  if (!field) return [];
  const list = Array.isArray(field) ? field : [field];
  return list
    .map((a) => {
      if (a.text?.trim()) return a.text.trim();
      const first = a.value?.[0];
      if (first?.address) {
        return first.name ? `${first.name} <${first.address}>` : first.address;
      }
      return "";
    })
    .filter(Boolean);
}

function normalizeAddr(email: string): string {
  const m = email.match(/<([^>]+)>/);
  return (m ? m[1] : email).trim().toLowerCase();
}

async function buildSkipFromSet(): Promise<Set<string>> {
  const skip = new Set<string>();
  const extra = (process.env.NXRENT_SUPPORT_IMAP_SKIP_FROM || "")
    .split(/[,;]/)
    .map((s) => normalizeAddr(s))
    .filter(Boolean);
  for (const e of extra) skip.add(e);

  try {
    const smtp = await getSmtpConfig();
    if (smtp.fromEmail) skip.add(normalizeAddr(smtp.fromEmail));
  } catch {
    /* optional */
  }

  const adminInbox = (process.env.ADMIN_SUPPORT_INBOX_EMAIL || "").trim();
  if (adminInbox) skip.add(normalizeAddr(adminInbox));

  return skip;
}

function headerValue(parsed: ParsedMail, name: string): string {
  const v = parsed.headers.get(name);
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.map(String).join(" ");
  return String(v);
}

function shouldSkipMessage(parsed: ParsedMail, skipFrom: Set<string>, imapUser: string): string | null {
  const fromTexts = addressTexts(parsed.from);
  const fromEmail = fromTexts[0] ? normalizeAddr(fromTexts[0]) : "";
  if (!fromEmail) return "no_from";

  if (skipFrom.has(fromEmail)) return "own_or_staff_sender";
  if (fromEmail === normalizeAddr(imapUser)) return "imap_user_sender";
  if (/mailer-daemon|postmaster|no-?reply@|bounce@/i.test(fromEmail)) return "system_sender";

  const autoSubmitted = headerValue(parsed, "auto-submitted");
  if (autoSubmitted && autoSubmitted.toLowerCase() !== "no") {
    return "auto_submitted";
  }

  const precedence = headerValue(parsed, "precedence").toLowerCase();
  if (precedence === "bulk" || precedence === "junk") return "bulk_precedence";

  return null;
}

const ENVELOPE_HEADER_NAMES = [
  "delivered-to",
  "x-original-to",
  "x-delivered-to",
  "envelope-to",
  "x-envelope-to",
  "x-rcpt-to",
  "x-forwarded-to",
] as const;

function collectEnvelopeAddresses(parsed: ParsedMail, rawSource?: string): string[] {
  const out: string[] = [];
  for (const name of ENVELOPE_HEADER_NAMES) {
    const v = headerValue(parsed, name);
    if (v.trim()) out.push(v);
  }
  // Hostinger / some MTAs only keep the plus-tag in raw Received / Delivered-To lines.
  if (rawSource) {
    const head = rawSource.slice(0, 12_000);
    const plusHits = head.match(/[a-z0-9._%+-]+\+\d{2}-?\d{4}@[a-z0-9.-]+/gi) || [];
    out.push(...plusHits);
  }
  return out;
}

function toInboundInput(
  parsed: Awaited<ReturnType<typeof simpleParser>>,
  rawSource?: string,
): InboundSupportEmailInput {
  const from = addressTexts(parsed.from)[0] || "";
  const to = [...addressTexts(parsed.to), ...addressTexts(parsed.cc), ...addressTexts(parsed.bcc)];
  const envelopeTo = collectEnvelopeAddresses(parsed, rawSource);
  const text = (parsed.text || "").trim();
  const html = typeof parsed.html === "string" ? parsed.html : "";
  const messageId = parsed.messageId || headerValue(parsed, "message-id") || undefined;
  const rawHeaders = rawSource
    ? rawSource.split(/\r?\n\r?\n/)[0]?.slice(0, 8_000)
    : undefined;

  return {
    from,
    to: to.length ? to : undefined,
    envelopeTo: envelopeTo.length ? envelopeTo : undefined,
    subject: parsed.subject || "",
    text: text || undefined,
    html: html || undefined,
    inReplyTo: parsed.inReplyTo || undefined,
    references: Array.isArray(parsed.references) ? parsed.references.join(" ") : parsed.references || undefined,
    messageId: messageId || undefined,
    rawHeaders,
  };
}

async function searchUnseenUids(
  client: ImapFlow,
  cfg: SupportImapConfig,
  errors: string[],
): Promise<number[]> {
  const max = cfg.maxPerRun;

  const trySearch = async (_label: string, query: Parameters<ImapFlow["search"]>[0]) => {
    const uids = await client.search(query, { uid: true });
    const list = uids === false ? [] : uids;
    return list.slice(-max);
  };

  try {
    return await trySearch("seen:false", { seen: false });
  } catch (err) {
    errors.push(formatImapError(err, "IMAP SEARCH (seen:false)"));
  }

  try {
    return await trySearch("not seen", { not: { seen: true } });
  } catch (err) {
    errors.push(formatImapError(err, "IMAP SEARCH (not seen)"));
  }

  try {
    const st = await client.status(cfg.mailbox, { unseen: true });
    const unseen = Number(st?.unseen ?? 0);
    if (!unseen) return [];

    const allRaw = await client.search({ all: true }, { uid: true });
    const all = allRaw === false ? [] : allRaw;
    if (!all.length) return [];

    const tail = all.slice(-Math.min(Math.max(max * 5, 30), 200));
    const out: number[] = [];
    for (const uid of tail) {
      const msg = await client.fetchOne(uid, { flags: true }, { uid: true });
      if (msg && msg.flags && !msg.flags.has("\\Seen")) {
        out.push(uid);
        if (out.length >= max) break;
      }
    }
    return out;
  } catch (err) {
    errors.push(formatImapError(err, "IMAP fallback flag scan"));
    return [];
  }
}

/**
 * Also pull recent Seen mail — opening a reply in Hostinger/Gmail marks \\Seen
 * before the cron runs, which previously dropped customer replies forever.
 */
async function searchRecentUids(
  client: ImapFlow,
  cfg: SupportImapConfig,
  errors: string[],
): Promise<number[]> {
  const max = Math.min(cfg.maxPerRun * 2, 60);
  const since = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
  try {
    const uids = await client.search({ since }, { uid: true });
    const list = uids === false ? [] : uids;
    return list.slice(-max);
  } catch (err) {
    errors.push(formatImapError(err, "IMAP SEARCH (since 3d)"));
    return [];
  }
}

function mergeUidBatches(primary: number[], secondary: number[], max: number): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const uid of [...primary, ...secondary]) {
    if (seen.has(uid)) continue;
    seen.add(uid);
    out.push(uid);
    if (out.length >= max) break;
  }
  return out;
}

export async function pollSupportInboundImap(): Promise<SupportImapPollResult> {
  const cfg = getSupportImapConfig();
  if (!cfg) {
    return {
      ok: true,
      configured: false,
      scanned: 0,
      processed: 0,
      skipped: 0,
      failed: 0,
      markedSeen: 0,
      errors: [],
    };
  }

  const imapEnv = resolveSupportImapEnv();
  const debugImap = ["1", "true", "yes", "on"].includes(
    (imapEnv.NXRENT_SUPPORT_IMAP_DEBUG || "").trim().toLowerCase(),
  );

  const skipFrom = await buildSkipFromSet();
  const result: SupportImapPollResult = {
    ok: true,
    configured: true,
    scanned: 0,
    processed: 0,
    skipped: 0,
    failed: 0,
    markedSeen: 0,
    errors: [],
  };

  if (debugImap) {
    result.debug = {
      host: cfg.host,
      port: cfg.port,
      user: cfg.user,
      passLength: cfg.pass.length,
      mailbox: cfg.mailbox,
      loginMethod: cfg.loginMethod,
    };
  }

  const auth: { user: string; pass: string; loginMethod?: string } = {
    user: cfg.user,
    pass: cfg.pass,
  };
  if (cfg.loginMethod) auth.loginMethod = cfg.loginMethod;

  const client = new ImapFlow({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    servername: cfg.host,
    auth,
    logger: false,
    connectionTimeout: 30_000,
    greetingTimeout: 20_000,
  });

  let lock: Awaited<ReturnType<ImapFlow["getMailboxLock"]>> | null = null;

  try {
    try {
      await client.connect();
    } catch (err) {
      result.ok = false;
      result.phase = "connect";
      result.errors.push(formatImapError(err, `IMAP connect ${cfg.host}:${cfg.port}`));
      if (debugImap) {
        result.errors.push(
          "Hint: log into Hostinger webmail with the same user/password; reset password in hPanel if needed. Titan mail uses imap.titan.email not imap.hostinger.com.",
        );
      }
    }

    if (result.phase !== "connect") {
      try {
        lock = await client.getMailboxLock(cfg.mailbox);
      } catch (err) {
        result.ok = false;
        result.phase = "mailbox";
        result.errors.push(
          formatImapError(
            err,
            `IMAP open mailbox "${cfg.mailbox}" (use INBOX; enable IMAP in Hostinger for this account)`,
          ),
        );
      }
    }

    if (result.phase === "connect" || result.phase === "mailbox") {
      return result;
    }

    try {
      const st = await client.status(cfg.mailbox, { unseen: true });
      result.mailboxUnseen = Number(st?.unseen ?? 0);
    } catch {
      /* optional */
    }

    const searchErrors: string[] = [];
    const unseen = await searchUnseenUids(client, cfg, searchErrors);
    const recent = await searchRecentUids(client, cfg, searchErrors);
    const batch = mergeUidBatches(unseen, recent, Math.min(cfg.maxPerRun * 2, 60));
    if (searchErrors.length && !batch.length) {
      result.ok = false;
      result.phase = "search";
      result.errors.push(...searchErrors);
    } else {
    if (searchErrors.length) {
      result.errors.push(...searchErrors.map((e) => `[recovered] ${e}`));
    }

      for (const uid of batch) {
        result.scanned += 1;
        let markSeen = false;

        try {
          const msg = await client.fetchOne(uid, { source: true }, { uid: true });
          if (!msg || !("source" in msg) || !msg.source) {
            result.failed += 1;
            result.errors.push(`uid ${uid}: empty source`);
            markSeen = true;
            continue;
          }

          const sourceBuf = Buffer.isBuffer(msg.source)
            ? msg.source
            : Buffer.from(String(msg.source));
          const rawSource = sourceBuf.toString("utf8");
          const parsed = await simpleParser(sourceBuf);
          const skipReason = shouldSkipMessage(parsed, skipFrom, cfg.user);
          if (skipReason) {
            result.skipped += 1;
            markSeen = true;
            continue;
          }

          const inbound = toInboundInput(parsed, rawSource);
          const body = (inbound.text || "").trim();
          if (!body && !(inbound.html || "").trim()) {
            result.skipped += 1;
            markSeen = true;
            continue;
          }

          const outcome = await processInboundSupportEmail(inbound);
          if (!outcome.ok) {
            result.failed += 1;
            const subj = (inbound.subject || "").slice(0, 80);
            result.errors.push(`uid ${uid} (${subj}): ${outcome.error}`);
            // Do not mark seen on match failure — retry next poll (and recent
            // backfill still picks up mail already opened in webmail/Gmail).
            continue;
          }

          if (outcome.skipped) {
            result.skipped += 1;
          } else {
            result.processed += 1;
          }
          markSeen = true;
        } catch (err) {
          result.failed += 1;
          result.errors.push(formatImapError(err, `uid ${uid}`));
        }

        if (markSeen) {
          await client.messageFlagsAdd(uid, ["\\Seen"], { uid: true });
          result.markedSeen += 1;
        }
      }
    }
  } catch (err) {
    result.ok = false;
    result.errors.push(formatImapError(err, "IMAP poll"));
  } finally {
    lock?.release();
    try {
      await client.logout();
    } catch {
      /* ignore */
    }
  }

  return result;
}
