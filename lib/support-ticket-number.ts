import type { Prisma } from "@/generated/prisma/client";

/** Display id e.g. `26-0002` (year + sequence within calendar year). */
function formatSupportTicketNumber(createdAt: Date, sequence: number): string {
  const yy = String(createdAt.getFullYear()).slice(2);
  return `${yy}-${String(sequence).padStart(4, "0")}`;
}

const TICKET_NUMBER_RE = /^(\d{2})-(\d{4})$/;

export function parseSupportTicketNumberToken(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const m = String(raw).trim().match(TICKET_NUMBER_RE);
  return m ? `${m[1]}-${m[2]}` : null;
}

/** Next ticket number for a new row (call inside create transaction). */
export async function assignSupportTicketNumber(
  tx: Prisma.TransactionClient,
  createdAt: Date = new Date(),
): Promise<string> {
  const yy = String(createdAt.getFullYear()).slice(2);
  const prefix = `${yy}-`;

  const latest = await tx.supportTicket.findFirst({
    where: { ticketNumber: { startsWith: prefix } },
    orderBy: { ticketNumber: "desc" },
    select: { ticketNumber: true },
  });

  let next = 1;
  if (latest?.ticketNumber) {
    const parsed = parseSupportTicketNumberToken(latest.ticketNumber);
    if (parsed?.startsWith(prefix)) {
      next = Number(parsed.split("-")[1]) + 1;
    }
  }

  return formatSupportTicketNumber(createdAt, next);
}

export function supportTicketNumberFromSubject(subject: string): string | null {
  const m = subject.match(/\[NXRENT\s*#(\d{2}-\d{4})\]/i);
  if (m) return parseSupportTicketNumberToken(m[1]);
  const m2 = subject.match(/#(\d{2}-\d{4})\b/);
  if (m2) return parseSupportTicketNumberToken(m2[1]);
  return null;
}

/** Extract bare email from `Name <addr@host>` or raw addr. */
export function extractEmailAddress(raw: string): string | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  const angled = s.match(/<([^>]+)>/);
  const addr = (angled ? angled[1] : s).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) return null;
  return addr;
}

/** Plus-address tag: `support+260002@` or `support+26-0002@` */
export function supportTicketNumberFromAddress(address: string): string | null {
  const addr = extractEmailAddress(address) ?? String(address || "").trim().toLowerCase();
  const local = addr.split("@")[0] ?? "";
  const plus = local.match(/\+([^@]+)$/);
  if (!plus) return null;
  const tag = plus[1].replace(/^ticket/i, "");
  if (TICKET_NUMBER_RE.test(tag)) return tag;
  const digits = tag.match(/^(\d{2})(\d{4})$/);
  if (digits) return `${digits[1]}-${digits[2]}`;
  return null;
}

/** Find first ticket number in free text (subject, headers, body snippet). */
export function supportTicketNumberFromText(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const text = String(raw);
  const tagged = text.match(/\[NXRENT\s*#(\d{2}-\d{4})\]/i);
  if (tagged) return parseSupportTicketNumberToken(tagged[1]);
  const hashed = text.match(/#(\d{2}-\d{4})\b/);
  if (hashed) return parseSupportTicketNumberToken(hashed[1]);
  // Plus-local forms embedded in headers: hello+260017@nxrent.com
  const plusDig = text.match(/\+[tT]?[iI]?[cC]?[kK]?[eE]?[tT]?(\d{2})(\d{4})@/i);
  if (plusDig) return parseSupportTicketNumberToken(`${plusDig[1]}-${plusDig[2]}`);
  const plusDash = text.match(/\+(\d{2}-\d{4})@/i);
  if (plusDash) return parseSupportTicketNumberToken(plusDash[1]);
  return null;
}

export function buildSupportReplyToAddress(ticketNumber: string, fromEmail: string): string | null {
  const at = fromEmail.trim().indexOf("@");
  if (at < 1) return null;
  const local = fromEmail.slice(0, at).trim();
  const domain = fromEmail.slice(at + 1).trim();
  if (!local || !domain) return null;
  const tag = ticketNumber.replace(/-/g, "");
  return `${local}+${tag}@${domain}`;
}

export function supportEmailSubjectLine(ticketNumber: string, subject: string, kind: "new" | "reply"): string {
  const base = subject.trim();
  const tag = `[NXRENT #${ticketNumber}]`;
  if (kind === "new") return `${tag} ${base}`;
  if (/^\[NXRENT\s*#/i.test(base)) return base.startsWith("Re:") ? base : `Re: ${base}`;
  return `Re: ${tag} ${base}`;
}
