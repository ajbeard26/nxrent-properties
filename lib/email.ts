/**
 * lib/email.ts
 * SMTP email sending via nodemailer.
 * Config is stored in the SystemConfig table so the admin can update it
 * without a redeploy.
 */

import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import { prisma } from "@/lib/prisma";
import {
  formatOwnerPlanRenewalTiming,
  ownerPlanRenewalEmailSubject,
} from "@/lib/owner-plan-renewal-timing";
import {
  buildSupportReplyToAddress,
  supportEmailSubjectLine,
} from "@/lib/support-ticket-number";
import { isGoogleConsumerEmail } from "@/lib/google-consumer-email";
import { SNAPSHOT_RETENTION_DAYS } from "@/lib/owner-account-closure";
import { buildOwnerWorkspaceClosureFeedback } from "@/lib/owner-workspace-closure-feedback";
import { planPaidDedupeKey } from "@/lib/notification-idempotency";

const DEFAULT_PUBLIC_URL = "https://nxrent.com";

function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  const value = (raw || "").trim();
  if (!value) return fallback;

  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`;

  try {
    const url = new URL(withProtocol);
    if (!url.hostname) return fallback;
    return `${url.protocol}//${url.host}`.replace(/\/$/, "");
  } catch {
    return fallback;
  }
}

/** Base URL for links in email bodies */
const APP_URL = normalizeBaseUrl(process.env.NEXT_PUBLIC_APP_URL, DEFAULT_PUBLIC_URL);

/** Marketplace/landing URL for marketing links in emails */
const MARKETPLACE_URL = normalizeBaseUrl(process.env.NEXT_PUBLIC_MARKETPLACE_URL, APP_URL);

function appLink(path: string) { return `${APP_URL}${path}`; }
function siteLink(path: string) { return `${MARKETPLACE_URL}${path}`; }

function smtpFriendlyError(err: unknown): string {
  const e = err as { message?: string; code?: string; command?: string; responseCode?: number; hostname?: string };
  const code = typeof e?.code === "string" ? e.code : "";
  const msg = typeof e?.message === "string" ? e.message : "Connection failed";

  if (code === "ENOTFOUND") {
    const hostHint = typeof e?.hostname === "string" && e.hostname.trim() ? ` (${e.hostname.trim()})` : "";
    return `SMTP host could not be resolved${hostHint}. Check the host spelling, and make sure your server/network allows DNS lookups and outbound SMTP.`;
  }

  if (code === "EAI_AGAIN") {
    return "DNS lookup for the SMTP host timed out. Try again, or check your server's DNS/network configuration.";
  }

  if (code === "ECONNREFUSED") {
    return "SMTP connection refused. Check host/port and allow outbound SMTP from your server/firewall.";
  }

  if (code === "ETIMEDOUT") {
    return "SMTP connection timed out. Check host/port, firewall rules, and whether your provider blocks outbound SMTP.";
  }

  if (code === "EAUTH" || e?.responseCode === 535) {
    return "SMTP authentication failed. Double-check username/password, and whether your provider requires an app password.";
  }

  if (code === "ESOCKET" && /certificate|self[-\s]?signed|tls/i.test(msg)) {
    return `TLS handshake failed. Try switching Security between SSL/TLS and STARTTLS, and confirm your provider's port requirements. (${msg})`;
  }

  return msg;
}

/* ─── Config types ───────────────────────────────────────────── */

export type SmtpConfig = {
  enabled: boolean;
  host: string;
  port: number;
  /**
   * Transport security behavior:
   * - AUTO: decide based on port / provider defaults (best-effort).
   * - SSL_TLS: implicit TLS (typically port 465) => Nodemailer `secure: true`.
   * - STARTTLS: explicit TLS upgrade (typically port 587) => Nodemailer `requireTLS: true`.
   */
  securityMode: "AUTO" | "SSL_TLS" | "STARTTLS";
  /** Back-compat flag (deprecated). Prefer `securityMode`. */
  secure: boolean;
  user: string;
  pass: string;
  fromName: string;
  fromEmail: string;
};

const CONFIG_DEFAULTS: SmtpConfig = {
  enabled: false,
  host: "",
  port: 587,
  securityMode: "STARTTLS",
  secure: false,
  user: "",
  pass: "",
  fromName: "NXRENT",
  fromEmail: "no-reply@nxrent.com",
};

/* ─── Load config from DB ────────────────────────────────────── */

export async function getSmtpConfig(): Promise<SmtpConfig> {
  try {
    const rows = await prisma.systemConfig.findMany({
      where: {
        key: {
          in: [
            "smtp_enabled",
            "smtp_host",
            "smtp_port",
            "smtp_secure",
            "smtp_security_mode",
            "smtp_user",
            "smtp_pass",
            "smtp_from_name",
            "smtp_from_email",
          ],
        },
      },
    });

    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    const secure = map["smtp_secure"] === "true";
    const modeRaw = (map["smtp_security_mode"] ?? "").trim().toUpperCase();
    const securityMode =
      modeRaw === "AUTO" || modeRaw === "SSL_TLS" || modeRaw === "STARTTLS"
        ? (modeRaw as SmtpConfig["securityMode"])
        : secure
          ? "SSL_TLS"
          : "STARTTLS";

    return {
      enabled: map["smtp_enabled"] === "true",
      host: map["smtp_host"] ?? CONFIG_DEFAULTS.host,
      port: map["smtp_port"] ? parseInt(map["smtp_port"], 10) : CONFIG_DEFAULTS.port,
      securityMode,
      secure,
      user: map["smtp_user"] ?? CONFIG_DEFAULTS.user,
      pass: map["smtp_pass"] ?? CONFIG_DEFAULTS.pass,
      fromName: map["smtp_from_name"] ?? CONFIG_DEFAULTS.fromName,
      fromEmail: map["smtp_from_email"] ?? CONFIG_DEFAULTS.fromEmail,
    };
  } catch {
    return CONFIG_DEFAULTS;
  }
}

/* ─── Save config to DB ──────────────────────────────────────── */

export async function saveSmtpConfig(cfg: Partial<SmtpConfig>): Promise<void> {
  const pairs: Array<[string, string]> = [];

  if (cfg.enabled !== undefined) pairs.push(["smtp_enabled", cfg.enabled ? "true" : "false"]);
  if (cfg.host !== undefined) pairs.push(["smtp_host", cfg.host]);
  if (cfg.port !== undefined) pairs.push(["smtp_port", String(cfg.port)]);
  if (cfg.securityMode !== undefined) {
    pairs.push(["smtp_security_mode", cfg.securityMode]);
    // Keep smtp_secure in sync for older reads/diagnostics.
    const secure =
      cfg.securityMode === "SSL_TLS" ? true : cfg.securityMode === "STARTTLS" ? false : undefined;
    if (secure !== undefined) pairs.push(["smtp_secure", secure ? "true" : "false"]);
  } else if (cfg.secure !== undefined) {
    // Deprecated: map boolean into a stable mode.
    pairs.push(["smtp_secure", cfg.secure ? "true" : "false"]);
    pairs.push(["smtp_security_mode", cfg.secure ? "SSL_TLS" : "STARTTLS"]);
  }
  if (cfg.user !== undefined) pairs.push(["smtp_user", cfg.user]);
  if (cfg.pass !== undefined && cfg.pass !== "••••••••") pairs.push(["smtp_pass", cfg.pass]);
  if (cfg.fromName !== undefined) pairs.push(["smtp_from_name", cfg.fromName]);
  if (cfg.fromEmail !== undefined) pairs.push(["smtp_from_email", cfg.fromEmail]);

  await Promise.all(
    pairs.map(([key, value]) =>
      prisma.systemConfig.upsert({
        where: { key },
        create: { key, value },
        update: { value },
      }),
    ),
  );
}

/* ─── Build transporter ──────────────────────────────────────── */

function buildTransporter(cfg: SmtpConfig): Transporter {
  const secure =
    cfg.securityMode === "SSL_TLS"
      ? true
      : cfg.securityMode === "STARTTLS"
        ? false
        : cfg.port === 465;
  const requireTLS = cfg.securityMode === "STARTTLS";

  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure,
    ...(requireTLS ? { requireTLS: true } : {}),
    auth: { user: cfg.user, pass: cfg.pass },
  });
}

/* ─── Core send function ─────────────────────────────────────── */

type SendEmailOptions = {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  type?: string; // for logging
  attachments?: Array<{ filename: string; content: Buffer; contentType?: string }>;
  replyTo?: string;
  headers?: Record<string, string>;
  /** When set, EmailLog row is scoped to this salon owner (automations activity, deduping). */
  ownerId?: string | null;
  /** Links log row to an invoice (dunning dedupe). */
  relatedInvoiceId?: string | null;
  /** Links log row to a support ticket (email reply threading). */
  relatedTicketId?: string | null;
  /**
   * When true, do not treat “SMTP disabled” as success (no silent skip).
   * Use for flows that must actually deliver (e.g. owner signup PIN).
   */
  requireSmtp?: boolean;
  /** Optional From override (Properties verified sender). Falls back to platform SMTP From. */
  fromName?: string | null;
  fromEmail?: string | null;
};

export async function sendEmail(opts: SendEmailOptions): Promise<{ ok: boolean; error?: string }> {
  const cfg = await getSmtpConfig();

  if (!cfg.enabled) {
    if (opts.requireSmtp) {
      return { ok: false, error: "SMTP not fully configured" };
    }
    // Silently skip when SMTP is disabled — don't throw
    return { ok: true };
  }

  if (!cfg.host || !cfg.user || !cfg.pass) {
    return { ok: false, error: "SMTP not fully configured" };
  }

  const transporter = buildTransporter(cfg);
  const fromName = opts.fromName?.trim() || cfg.fromName;
  const fromEmail = opts.fromEmail?.trim() || cfg.fromEmail;
  const from = `"${fromName}" <${fromEmail}>`;
  const toLine = Array.isArray(opts.to) ? opts.to.join(", ") : opts.to;
  const ownerLog =
    opts.ownerId != null && String(opts.ownerId).trim() !== ""
      ? { ownerId: String(opts.ownerId).trim() }
      : {};
  const invoiceLog =
    opts.relatedInvoiceId != null && String(opts.relatedInvoiceId).trim() !== ""
      ? { relatedInvoiceId: String(opts.relatedInvoiceId).trim() }
      : {};
  const ticketLog =
    opts.relatedTicketId != null && String(opts.relatedTicketId).trim() !== ""
      ? { relatedTicketId: String(opts.relatedTicketId).trim() }
      : {};

  try {
    const info = await transporter.sendMail({
      from,
      to: toLine,
      replyTo: opts.replyTo,
      subject: opts.subject,
      html: opts.html,
      text: opts.text ?? htmlToPlainText(opts.html),
      attachments: opts.attachments,
      headers: opts.headers,
    });

    const accepted = Array.isArray(info.accepted) ? info.accepted.filter(Boolean) : [];
    const rejected = Array.isArray(info.rejected) ? info.rejected.filter(Boolean) : [];
    const pending = Array.isArray((info as { pending?: unknown[] }).pending)
      ? ((info as { pending?: unknown[] }).pending ?? []).filter(Boolean)
      : [];

    if (accepted.length === 0 || rejected.length > 0 || pending.length > 0) {
      const deliveryMsg =
        typeof info.response === "string" && info.response.trim()
          ? info.response.trim()
          : `accepted=${accepted.length} rejected=${rejected.length} pending=${pending.length}`;

      await prisma.emailLog.create({
        data: {
          to: toLine,
          subject: opts.subject,
          type: opts.type ?? "generic",
          status: "failed",
          error: deliveryMsg,
          ...ownerLog,
          ...invoiceLog,
          ...ticketLog,
        },
      });

      return { ok: false, error: `SMTP did not fully accept the recipient. ${deliveryMsg}` };
    }

    await prisma.emailLog.create({
      data: {
        to: toLine,
        subject: opts.subject,
        type: opts.type ?? "generic",
        status: "sent",
        ...ownerLog,
        ...invoiceLog,
        ...ticketLog,
      },
    });

    return { ok: true };
  } catch (err) {
    const msg = smtpFriendlyError(err);

    await prisma.emailLog.create({
      data: {
        to: toLine,
        subject: opts.subject,
        type: opts.type ?? "generic",
        status: "failed",
        error: msg,
        ...ownerLog,
        ...invoiceLog,
        ...ticketLog,
      },
    });

    return { ok: false, error: msg };
  }
}

/**
 * Inbox for new support-ticket alerts (marketplace staff).
 * Set **`ADMIN_SUPPORT_INBOX_EMAIL`** on the server (defaults to `to@nxrent.com`).
 * Call sites: `app/api/support-tickets/route.ts` (owner POST), `app/api/public-support/route.ts` (public POST).
 */
const ADMIN_SUPPORT_INBOX_EMAIL = (process.env.ADMIN_SUPPORT_INBOX_EMAIL || "to@nxrent.com").trim() || "to@nxrent.com";

export function escapeEmailHtml(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Plain-text fallback for clients that hide or strip HTML (common on mobile). */
function htmlToPlainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<\/tr>/gi, "\n")
    .replace(/<\/h[1-6]>/gi, "\n\n")
    .replace(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, label) => {
      const text = String(label).replace(/<[^>]+>/g, "").trim();
      return text && text !== href ? `${text}: ${href}` : href;
    })
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/** Fire-and-forget friendly: skips when SMTP disabled (same as other operational mail). */
export async function notifyAdminSupportInboxNewTicket(opts: {
  ticketId: string;
  ticketNumber: string;
  subject: string;
  category: string;
  priority: string;
  requesterSummary: string;
  messagePreview: string;
}): Promise<{ ok: boolean; error?: string }> {
  const cfg = await getSmtpConfig();
  const subjectLine = `[NXRENT #${opts.ticketNumber}] New support ticket: ${opts.subject}`;
  const replyTo = buildSupportReplyToAddress(opts.ticketNumber, cfg.fromEmail);
  const preview = opts.subject.slice(0, 120);
  const body = `
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">A new support ticket was submitted. Open the Support Center in the admin console to triage and reply.</p>
        ${emailMeta([
          ["Ticket", escapeEmailHtml(`#${opts.ticketNumber}`)],
          ["Category", escapeEmailHtml(opts.category)],
          ["Priority", escapeEmailHtml(opts.priority)],
          ["Requester", escapeEmailHtml(opts.requesterSummary)],
        ])}
        <p style="margin:18px 0 8px;font-size:11px;font-weight:800;letter-spacing:0.14em;text-transform:uppercase;color:#94a3b8;">Message preview</p>
        <div style="font-size:14px;line-height:1.55;color:#0f172a;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px;white-space:pre-wrap;">${escapeEmailHtml(opts.messagePreview.slice(0, 2000))}</div>
        <p style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#94a3b8;">Staff inbox for this alert: <strong style="color:#64748b;">${escapeEmailHtml(ADMIN_SUPPORT_INBOX_EMAIL)}</strong> (env <code style="font-size:11px;background:#f1f5f9;padding:2px 6px;border-radius:6px;">ADMIN_SUPPORT_INBOX_EMAIL</code>)</p>
        ${emailButton("Open Support Center", appLink("/admin/support"))}
      `;
  let messageIdHost = "nxrent.com";
  try {
    messageIdHost = new URL(APP_URL).host || messageIdHost;
  } catch {
    /* keep default */
  }
  return sendEmail({
    to: ADMIN_SUPPORT_INBOX_EMAIL,
    subject: subjectLine,
    replyTo: replyTo ?? undefined,
    type: "admin_support_ticket_new",
    relatedTicketId: opts.ticketId,
    headers: {
      "Message-ID": `<support-${opts.ticketId}@${messageIdHost}>`,
    },
    html: emailBase({
      title: "New support ticket",
      preview,
      body,
    }),
  });
}

/** Staff alert when a salon pays their NXRENT plan (not renter booth rent). */
export async function notifyAdminNxrentPlanPaid(opts: {
  ownerId: string;
  paymentId: string;
  ownerName?: string | null;
  ownerEmail?: string | null;
  salonName?: string | null;
  plan?: string | null;
  amountCents: number;
  paidAt: Date;
  invoiceNumber?: string | null;
  stripeInvoiceId?: string | null;
  headline: string;
}): Promise<{ ok: boolean; error?: string; skipped?: boolean }> {
  const cfg = await getSmtpConfig();
  if (!cfg.enabled) return { ok: false, skipped: true, error: "SMTP disabled" };

  const amount = (opts.amountCents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  });
  const paidOn = opts.paidAt.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const salon = opts.salonName?.trim() || opts.ownerName?.trim() || "Workspace";
  const planLabel =
    String(opts.plan || "").toUpperCase() === "SOLO"
      ? "Starter"
      : String(opts.plan || "").toUpperCase() === "SCALE"
        ? "Scale"
        : "Growth";
  const logicalKey = planPaidDedupeKey({
    stripeInvoiceId: opts.stripeInvoiceId,
    paymentId: opts.paymentId,
  });
  const dedupeKey = logicalKey
    ? `[${logicalKey}]`
    : opts.stripeInvoiceId?.trim()
      ? `[PLAN#${opts.stripeInvoiceId.trim()}]`
      : `[PLANPAY#${opts.paymentId}]`;
  const already = await prisma.emailLog.findFirst({
    where: {
      type: "admin_nxrent_plan_paid",
      status: "sent",
      OR: [
        { subject: { contains: dedupeKey } },
        ...(opts.stripeInvoiceId?.trim()
          ? [{ subject: { contains: `[PLAN#${opts.stripeInvoiceId.trim()}]` } }]
          : []),
        { subject: { contains: `[PLANPAY#${opts.paymentId}]` } },
      ],
    },
    select: { id: true },
  });
  if (already) return { ok: true, skipped: true };

  const subject = `${dedupeKey} NXRENT plan paid — ${amount} · ${salon}`;
  return sendEmail({
    ownerId: opts.ownerId,
    to: ADMIN_SUPPORT_INBOX_EMAIL,
    subject,
    type: "admin_nxrent_plan_paid",
    html: emailBase({
      title: "NXRENT plan payment received",
      preview: opts.headline,
      body: `
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">
          A salon paid their NXRENT software plan. This is not booth rent.
        </p>
        ${emailMeta([
          ["Salon", escapeEmailHtml(salon)],
          ["Owner", escapeEmailHtml(opts.ownerEmail?.trim() || opts.ownerName?.trim() || "—")],
          ["Plan", escapeEmailHtml(planLabel)],
          ["Amount", escapeEmailHtml(amount)],
          ["Paid on", escapeEmailHtml(paidOn)],
          ...(opts.invoiceNumber ? [["Invoice #", escapeEmailHtml(opts.invoiceNumber)] as [string, string]] : []),
        ])}
        ${emailButton("Open plan payments", appLink("/admin/tools/billing"))}
        ${emailButton("Open owner", appLink(`/admin/clients/owner/${opts.ownerId}`))}
      `,
    }),
  });
}

/* ─── Test connection ────────────────────────────────────────── */

export async function testSmtpConnection(
  cfg: SmtpConfig,
  testTo: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!cfg.host || !cfg.user || !cfg.pass) {
    return { ok: false, error: "Fill in all SMTP fields before testing." };
  }

  const transporter = buildTransporter(cfg);

  try {
    await transporter.verify();
    const info = await transporter.sendMail({
      from: `"${cfg.fromName}" <${cfg.fromEmail}>`,
      to: testTo,
      subject: "NXRENT · SMTP test email",
      html: emailBase({
        title: "SMTP connection working",
        preview: "Your NXRENT email settings are configured correctly.",
        body: `
          <p style="margin:0 0 16px">Great news — your SMTP settings are connected and working correctly.</p>
          <p style="margin:0 0 16px">Transactional emails (welcome messages, invoice notifications, maintenance updates, and support replies) will now be delivered to your owners and renters.</p>
          ${emailButton("Open admin tools", appLink("/admin/tools/email"))}
        `,
      }),
    });

    const accepted = Array.isArray(info.accepted) ? info.accepted.filter(Boolean) : [];
    const rejected = Array.isArray(info.rejected) ? info.rejected.filter(Boolean) : [];
    const pending = Array.isArray((info as { pending?: unknown[] }).pending)
      ? ((info as { pending?: unknown[] }).pending ?? []).filter(Boolean)
      : [];
    if (accepted.length === 0 || rejected.length > 0 || pending.length > 0) {
      const deliveryMsg =
        typeof info.response === "string" && info.response.trim()
          ? info.response.trim()
          : `accepted=${accepted.length} rejected=${rejected.length} pending=${pending.length}`;
      return { ok: false, error: `SMTP did not fully accept the recipient. ${deliveryMsg}` };
    }

    return { ok: true };
  } catch (err) {
    return { ok: false, error: smtpFriendlyError(err) };
  }
}

/* ─── HTML base template ─────────────────────────────────────── */

function emailBase({ title, preview, body }: { title: string; preview: string; body: string }) {
  // Prefer the app origin so transactional mail keeps working when marketplace CDN/host differs.
  const logoUrl = `${APP_URL}/nxrent-email-logo.png`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="x-apple-disable-message-reformatting" />
<title>${title}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
<style>
  @media screen and (max-width: 620px) {
    .email-shell { width: 100% !important; }
    .email-pad { padding-left: 18px !important; padding-right: 18px !important; }
    .email-column { display: block !important; width: 100% !important; padding: 0 0 18px !important; }
    .email-logo { height: 36px !important; width: auto !important; max-width: 160px !important; }
    .email-h1 { font-size: 20px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${preview}</div>
<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#f4f4f5;">
  <tr>
    <td align="center" style="padding:24px 12px;">
      <table class="email-shell" width="560" cellpadding="0" cellspacing="0" role="presentation" style="max-width:560px;width:100%;">
        <tr>
          <td class="email-pad" style="background:#ffffff;border:1px solid #e5e7eb;border-bottom:0;border-radius:10px 10px 0 0;padding:18px 24px 14px;">
            <a href="${appLink("/")}" style="text-decoration:none;display:inline-block;color:#0f172a;">
              <img
                class="email-logo"
                src="${logoUrl}"
                width="160"
                height="50"
                alt="NXRENT Workspace"
                style="display:block;border:0;outline:none;text-decoration:none;height:auto;max-width:160px;width:160px;"
              />
              <span style="display:block;margin-top:8px;font-size:15px;font-weight:800;letter-spacing:-0.02em;color:#0f172a;line-height:1.2;">
                NXRENT Workspace
              </span>
            </a>
          </td>
        </tr>
        <tr>
          <td class="email-pad" style="background:#ffffff;border:1px solid #e5e7eb;border-top:1px solid #f4f4f5;padding:22px 24px 24px;">
            <h1 class="email-h1" style="margin:0 0 14px;font-size:22px;font-weight:800;color:#111827;line-height:1.3;letter-spacing:-0.02em;">${title}</h1>
            ${body}
          </td>
        </tr>
        <tr>
          <td class="email-pad" style="background:#fafafa;border:1px solid #e5e7eb;border-top:0;border-radius:0 0 10px 10px;padding:22px 32px;">
            <table width="100%" cellpadding="0" cellspacing="0" role="presentation">
              <tr>
                <td class="email-column" valign="top" style="width:34%;padding-right:24px;">
                  <p style="margin:0 0 10px;font-size:11px;font-weight:800;color:#111827;text-transform:uppercase;letter-spacing:0.06em;">Product</p>
                  <p style="margin:0 0 8px;"><a href="${siteLink("/features")}" style="font-size:13px;color:#4b5563;text-decoration:none;">Features</a></p>
                  <p style="margin:0 0 8px;"><a href="${siteLink("/pricing")}" style="font-size:13px;color:#4b5563;text-decoration:none;">Pricing</a></p>
                  <p style="margin:0;"><a href="${appLink("/login")}" style="font-size:13px;color:#4b5563;text-decoration:none;">Sign in</a></p>
                </td>
                <td class="email-column" valign="top" style="width:33%;padding-right:24px;">
                  <p style="margin:0 0 10px;font-size:11px;font-weight:800;color:#111827;text-transform:uppercase;letter-spacing:0.06em;">Support</p>
                  <p style="margin:0 0 8px;"><a href="${siteLink("/contact-support")}" style="font-size:13px;color:#4b5563;text-decoration:none;">Contact support</a></p>
                  <p style="margin:0;"><a href="${appLink("/support")}" style="font-size:13px;color:#4b5563;text-decoration:none;">Help center</a></p>
                </td>
                <td class="email-column" valign="top" style="width:33%;">
                  <p style="margin:0 0 10px;font-size:11px;font-weight:800;color:#111827;text-transform:uppercase;letter-spacing:0.06em;">Legal</p>
                  <p style="margin:0 0 8px;"><a href="${siteLink("/privacy")}" style="font-size:13px;color:#4b5563;text-decoration:none;">Privacy policy</a></p>
                  <p style="margin:0 0 8px;"><a href="${siteLink("/terms")}" style="font-size:13px;color:#4b5563;text-decoration:none;">Terms of service</a></p>
                  <p style="margin:0 0 8px;"><a href="${siteLink("/legal/nxrent-payments")}" style="font-size:13px;color:#4b5563;text-decoration:none;">Payment terms</a></p>
                  <p style="margin:0;"><a href="${siteLink("/legal/sms-opt-in")}" style="font-size:13px;color:#4b5563;text-decoration:none;">SMS terms</a></p>
                </td>
              </tr>
            </table>
            <p style="margin:22px 0 0;padding-top:18px;border-top:1px solid #e5e7eb;font-size:11px;line-height:1.7;color:#6b7280;">
              NXRENT — Built for Beauty. Made for Business. Payment is processed by the salon owner through their connected payment provider. Payment-provider processing terms and fees apply.
            </p>
            <p style="margin:10px 0 0;font-size:11px;line-height:1.7;color:#9ca3af;">
              &copy; ${new Date().getFullYear()} NXRENT. All rights reserved. This is a transactional message about your NXRENT account or workspace activity.
            </p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

function emailButton(
  label: string,
  href: string,
  opts?: { background?: string; margin?: string },
) {
  const background = opts?.background ?? "#0a0a0a";
  const margin = opts?.margin ?? "24px 0 0";
  return `<table cellpadding="0" cellspacing="0" role="presentation" style="margin:${margin};">
    <tr>
      <td style="background:${background};border-radius:8px;">
        <a href="${href}" style="display:inline-block;padding:13px 28px;font-size:14px;font-weight:800;color:#ffffff;text-decoration:none;">${label}</a>
      </td>
    </tr>
  </table>`;
}

function emailMeta(rows: Array<[string, string]>) {
  return `<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin:18px 0;border:1px solid #eef2f7;border-radius:8px;overflow:hidden;">
    ${rows
      .map(
        ([k, v], i) => `<tr style="background:${i % 2 === 0 ? "#f9fafb" : "#ffffff"};">
      <td style="padding:10px 14px;font-size:13px;font-weight:700;color:#64748b;width:40%;">${k}</td>
      <td style="padding:10px 14px;font-size:13px;color:#0f172a;">${v}</td>
    </tr>`,
      )
      .join("")}
  </table>`;
}

function ownerPrefersGoogleSignIn(email: string, googleSub?: string | null): boolean {
  return Boolean(googleSub) || isGoogleConsumerEmail(email);
}

/** Billing / hold emails: Gmail and linked Google accounts sign in via OAuth, not password. */
function emailOwnerBillingAccessCta(opts: {
  to: string;
  googleSub?: string | null;
  buttonLabel?: string;
  billingHint?: boolean;
}): string {
  if (!ownerPrefersGoogleSignIn(opts.to, opts.googleSub)) {
    const href =
      opts.buttonLabel === "Go to dashboard" || opts.buttonLabel === "Open your workspace"
        ? appLink("/dashboard")
        : appLink("/settings?tab=billing");
    return emailButton(opts.buttonLabel ?? "Open billing in Settings", href);
  }
  const safeEmail = escapeEmailHtml(opts.to.trim());
  const afterSignIn =
    opts.billingHint === false
      ? "Then open your NXRENT dashboard."
      : "Then open <strong>Settings → Billing</strong> to pay or update your payment method.";
  return `
    ${emailButton(opts.buttonLabel ?? "Sign in to NXRENT", appLink("/login"))}
    <p style="margin:16px 0 0;font-size:14px;color:#6b7280;line-height:1.7;">
      Use <strong>Continue with Google</strong> on the sign-in page with <strong>${safeEmail}</strong> — no password needed.
      ${afterSignIn}
    </p>
  `;
}

function emailParagraphs(text: string) {
  return escapeEmailHtml(text)
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;white-space:pre-wrap;">${paragraph}</p>`)
    .join("");
}

/* ─── Typed email helpers ────────────────────────────────────── */

const DEFAULT_PROSPECT_REPLY_SUBJECT = "We received your application";
const DEFAULT_PROSPECT_REPLY_BODY =
  "Thanks for reaching out. We received your application and will review it soon. If a suite is a fit, we will follow up with next steps.";

type ProspectEmailEntry = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  suitePreference: string | null;
  desiredStart: Date | null;
  notes: string | null;
  followUpAt?: Date | null;
};

type ProspectEmailOwner = {
  email: string;
  name: string | null;
  salonName: string | null;
};

function prospectMeta(entry: ProspectEmailEntry) {
  return emailMeta([
    ["Name", escapeEmailHtml(entry.name)],
    ["Email", escapeEmailHtml(entry.email || "Not provided")],
    ["Phone", escapeEmailHtml(entry.phone || "Not provided")],
    ["Workspace preference", escapeEmailHtml(entry.suitePreference || "Not provided")],
    [
      "Desired start",
      escapeEmailHtml(entry.desiredStart ? entry.desiredStart.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "Not provided"),
    ],
  ]);
}

export async function sendOwnerNewProspectEmail(opts: {
  owner: ProspectEmailOwner;
  entry: ProspectEmailEntry;
  href?: string;
  ownerId?: string | null;
}) {
  const salonName = opts.owner.salonName?.trim() || "your salon";
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.owner.email,
    subject: `New prospect for ${salonName}: ${opts.entry.name}`,
    type: "owner_new_prospect",
    html: emailBase({
      title: "New prospect application",
      preview: `${opts.entry.name} submitted through your public page.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">${escapeEmailHtml(opts.entry.name)} submitted a prospect application for ${escapeEmailHtml(salonName)}.</p>
        ${prospectMeta(opts.entry)}
        ${
          opts.entry.notes
            ? `<p style="margin:18px 0 8px;font-size:11px;font-weight:800;letter-spacing:0.14em;text-transform:uppercase;color:#94a3b8;">Notes</p><div style="font-size:14px;line-height:1.55;color:#0f172a;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px;white-space:pre-wrap;">${escapeEmailHtml(opts.entry.notes.slice(0, 2000))}</div>`
            : ""
        }
        ${emailButton("Open prospects", opts.href || appLink("/waitlist"))}
      `,
    }),
  });
}

export async function sendProspectAutoReplyEmail(opts: {
  owner: ProspectEmailOwner & {
    prospectAutoReplySubject?: string | null;
    prospectAutoReplyBody?: string | null;
  };
  entry: ProspectEmailEntry;
  ownerId?: string | null;
}) {
  if (!opts.entry.email) return { ok: true };
  const salonName = opts.owner.salonName?.trim() || "the salon";
  const subject = (opts.owner.prospectAutoReplySubject || DEFAULT_PROSPECT_REPLY_SUBJECT).trim();
  const bodyText = (opts.owner.prospectAutoReplyBody || DEFAULT_PROSPECT_REPLY_BODY).trim();

  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.entry.email,
    subject,
    type: "prospect_auto_reply",
    html: emailBase({
      title: subject,
      preview: `${salonName} received your application.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">Hi ${escapeEmailHtml(opts.entry.name)},</p>
        ${emailParagraphs(bodyText)}
        <p style="margin:18px 0 0;font-size:13px;line-height:1.65;color:#64748b;">Sent by ${escapeEmailHtml(salonName)} via NXRENT.</p>
      `,
    }),
  });
}

/** Ask a waitlist prospect to finish missing application details via /apply/[token]. */
export async function sendProspectApplicationCompleteEmail(opts: {
  to: string;
  prospectName: string;
  salonName: string;
  applyUrl: string;
  neededLabels: string[];
  message?: string | null;
  ownerId?: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  const salonName = opts.salonName.trim() || "the salon";
  const subject = `Finish your application — ${salonName}`;
  const neededList =
    opts.neededLabels.length > 0
      ? `<ul style="margin:0 0 20px;padding-left:20px;font-size:15px;line-height:1.65;color:#334155;">${opts.neededLabels
          .map((label) => `<li>${escapeEmailHtml(label)}</li>`)
          .join("")}</ul>`
      : "";
  const note = opts.message?.trim()
    ? `<p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">${escapeEmailHtml(opts.message.trim())}</p>`
    : "";

  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject,
    type: "prospect_application_complete",
    html: emailBase({
      title: "Finish your application",
      preview: `${salonName} needs a few more details to review your application.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">Hi ${escapeEmailHtml(opts.prospectName)},</p>
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">
          <strong>${escapeEmailHtml(salonName)}</strong> asked you to finish a few details on your suite application.
        </p>
        ${note}
        ${neededList}
        <p style="margin:0 0 8px;">${emailButton("Complete application", opts.applyUrl)}</p>
        <p style="margin:18px 0 0;font-size:13px;line-height:1.65;color:#64748b;">This secure link expires in 14 days. Sent by ${escapeEmailHtml(salonName)} via NXRENT.</p>
      `,
    }),
  });
}

/**
 * Tour invitation email sent to a waitlist prospect when the owner schedules a tour.
 * Sent to the prospect's email — not to the owner.
 */
export async function sendTourInvitationEmail(opts: {
  to: string;
  prospectName: string;
  salonName: string;
  tourAt: Date;
  tourLocation?: string | null;
  ownerEmail?: string;
  ownerId?: string | null;
  googleCalendarUrl?: string;
  icsAttachment?: Buffer;
}): Promise<{ ok: boolean; error?: string }> {
  const { to, prospectName, salonName, tourAt, tourLocation, ownerEmail, ownerId, googleCalendarUrl, icsAttachment } =
    opts;
  const tourDateStr = tourAt.toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  const tourTimeStr = tourAt.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  const tourLabel = `${tourDateStr} at ${tourTimeStr}`;
  const locationBlock = tourLocation?.trim()
    ? `<p style="margin:0 0 8px;font-size:14px;line-height:1.65;color:#334155;"><strong>Location:</strong> ${escapeEmailHtml(tourLocation.trim())}</p>`
    : "";

  const calendarBlock = googleCalendarUrl
    ? `<p style="margin:16px 0 0;">${emailButton("Add to Google Calendar", googleCalendarUrl)}</p>`
    : "";

  return sendEmail({
    ownerId,
    to,
    subject: `Your tour at ${salonName} — ${tourDateStr}`,
    type: "prospect_tour_invite",
    attachments: icsAttachment
      ? [{ filename: "suite-tour.ics", content: icsAttachment, contentType: "text/calendar; method=REQUEST" }]
      : undefined,
    html: emailBase({
      title: "Tour scheduled!",
      preview: `Your tour at ${salonName} is confirmed for ${tourDateStr}.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">Hi ${escapeEmailHtml(prospectName)},</p>
        <p style="margin:0 0 20px;font-size:15px;line-height:1.65;color:#334155;">
          Great news — your tour at <strong>${escapeEmailHtml(salonName)}</strong> has been scheduled.
        </p>
        <div style="margin:0 0 24px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:20px 24px;">
          <p style="margin:0 0 4px;font-size:11px;font-weight:800;letter-spacing:0.14em;text-transform:uppercase;color:#94a3b8;">Tour date &amp; time</p>
          <p style="margin:0;font-size:20px;font-weight:700;color:#0f172a;">${escapeEmailHtml(tourLabel)}</p>
          ${locationBlock}
        </div>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.65;color:#64748b;">
          A calendar file is attached — open it to add this tour to Apple Calendar, Outlook, or Google Calendar.
          Please arrive a few minutes early. If you need to reschedule, reply to this email or contact the salon directly.
        </p>
        ${calendarBlock}
        ${ownerEmail ? `<p style="margin:16px 0 0;font-size:12px;color:#94a3b8;">Questions? Reply to <a href="mailto:${escapeEmailHtml(ownerEmail)}" style="color:#0d9488;">${escapeEmailHtml(ownerEmail)}</a></p>` : ""}
        <p style="margin:16px 0 0;font-size:13px;color:#94a3b8;">Sent by ${escapeEmailHtml(salonName)} via NXRENT.</p>
      `,
    }),
  });
}

export async function sendOwnerProspectFollowUpReminderEmail(opts: {
  owner: ProspectEmailOwner;
  entry: ProspectEmailEntry;
  ownerId?: string | null;
}) {
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.owner.email,
    subject: `Follow up with ${opts.entry.name}`,
    type: "owner_prospect_followup",
    html: emailBase({
      title: "Prospect follow-up reminder",
      preview: `Reminder to contact ${opts.entry.name}.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">You asked to be reminded to follow up with ${escapeEmailHtml(opts.entry.name)}.</p>
        ${prospectMeta(opts.entry)}
        ${emailButton("Open prospects", appLink("/waitlist"))}
      `,
    }),
  });
}

export async function sendTenantWelcomePacketEmail(opts: {
  to: string;
  tenantName: string;
  salonName: string;
  pdf: Buffer;
  filename: string;
  ownerId?: string | null;
}) {
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `Welcome packet from ${opts.salonName}`,
    type: "tenant_welcome_packet",
    attachments: [{ filename: opts.filename, content: opts.pdf, contentType: "application/pdf" }],
    html: emailBase({
      title: `Welcome to ${escapeEmailHtml(opts.salonName)}`,
      preview: "Your digital welcome packet is attached.",
      body: `
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">Hi ${escapeEmailHtml(opts.tenantName)},</p>
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">Your digital welcome packet is attached. It includes move-in details, WiFi, parking, salon rules, and key contacts.</p>
      `,
    }),
  });
}

/** Welcome email to new salon owner after registration */
export async function sendWelcomeEmail(opts: {
  to: string;
  ownerName: string;
  salonName: string;
  plan: string;
  founding: boolean;
  ownerId?: string | null;
}) {
  const planLabels: Record<string, string> = {
    SOLO: "Starter · $33/mo",
    GROWTH: "Growth · $66/mo",
    SCALE: "Scale · $99/mo",
  };
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `Welcome to NXRENT, ${opts.ownerName.split(" ")[0]} — your salon workspace is ready`,
    type: "welcome",
    html: emailBase({
      title: `Welcome to NXRENT, ${opts.ownerName.split(" ")[0]}.`,
      preview: "Your salon rental workspace is live. Here's how to get started.",
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Your <strong>${opts.salonName}</strong> workspace is live. You can now add suites, onboard renters, and start collecting booth rent automatically.
        </p>
        ${emailMeta([
          ["Plan", planLabels[opts.plan] ?? opts.plan],
          ["Founding price", opts.founding ? "Yes — 50% off locked in" : "Standard pricing"],
          ["Free trial", "7 days included"],
        ])}
        <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          Start by adding your first suite, then onboard a renter. Your tenants will get their own portal to pay invoices and submit maintenance requests.
        </p>
        <p style="margin:0 0 16px;font-size:13px;color:#6b7280;line-height:1.65;">
          If your workspace requires email verification, you will also receive a separate message with a short code. Enter it on the verify screen before using the dashboard.
        </p>
        ${emailButton("Open your dashboard", appLink("/dashboard"))}
      `,
    }),
  });
}

/** Gentle nudge when someone started Google signup but did not finish the short profile step. */
export async function sendGoogleOnboardingNudgeEmail(opts: {
  to: string;
  ownerName: string;
  ownerId?: string | null;
}) {
  const first = opts.ownerName.trim().split(/\s+/)[0] || "there";
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: "Finish setting up your salon in 30 seconds",
    type: "google_onboarding_nudge",
    html: emailBase({
      title: `You're almost in, ${first}.`,
      preview: "One quick step left to unlock your NXRENT workspace.",
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          You started joining NXRENT with Google. Add your salon name and a few details — it takes under a minute — then you can invite renters and turn on billing.
        </p>
        ${emailButton("Finish setup", appLink("/onboarding/google"))}
        <p style="margin:16px 0 0;font-size:13px;color:#6b7280;line-height:1.65;">
          If you did not try to create an NXRENT account, you can ignore this email.
        </p>
      `,
    }),
  });
}

/** Growth+ automation: salon owner → renter birthday or work-anniversary message. */
export async function sendRenterMilestoneAutomationEmail(opts: {
  to: string;
  tenantName: string;
  salonName: string;
  subject: string;
  bodyText: string;
  ownerId: string;
  type: "renter_birthday" | "renter_work_anniversary";
}) {
  const first = opts.tenantName.trim().split(/\s+/)[0] || "there";
  const paragraphs = opts.bodyText
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map(
      (p) =>
        `<p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">${escapeEmailHtml(p)}</p>`,
    )
    .join("");
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: opts.subject,
    type: opts.type,
    html: emailBase({
      title: opts.subject,
      preview: opts.bodyText.slice(0, 120),
      body: `
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">Hi ${escapeEmailHtml(first)},</p>
        ${paragraphs || `<p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">${escapeEmailHtml(opts.bodyText)}</p>`}
        ${emailButton("Open your portal", appLink("/portal"))}
      `,
    }),
  });
}

/** Welcome email when a renter portal login is first created (owner added email + password). */
export async function sendTenantWelcomeEmail(opts: {
  to: string;
  tenantName: string;
  salonName: string;
  suiteName: string;
  ownerName: string;
  ownerId?: string | null;
}) {
  const first = opts.tenantName.trim().split(/\s+/)[0] || "there";
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `Your renter portal for ${opts.salonName} is ready`,
    type: "tenant_welcome",
    html: emailBase({
      title: `Hi ${first} — your portal is set up`,
      preview: `Sign in to pay rent, view invoices, and message ${opts.salonName}.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          <strong>${opts.ownerName}</strong> has enabled your renter portal at <strong>${opts.salonName}</strong>
          (${opts.suiteName}). Use the email and password they shared with you to sign in.
        </p>
        ${emailMeta([
          ["Salon", opts.salonName],
          ["Unit", opts.suiteName],
        ])}
        <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          You can pay invoices, track payment history, and submit maintenance requests from your portal. If you did not expect this email, contact the salon or reply to your landlord.
        </p>
        <p style="margin:16px 0;font-size:14px;color:#475569;line-height:1.7;">
          Your renter portal is free and separate from the salon owner&rsquo;s workspace. You do not need to start a trial or purchase an NXRENT plan.
        </p>
        ${emailButton("Open renter portal", appLink("/portal"))}
      `,
    }),
  });
}

export async function sendPortalAccessEmail(opts: {
  to: string;
  name: string;
  role: "OWNER" | "TENANT";
  temporaryPassword?: string;
  useGoogleSignIn?: boolean;
  workspaceName: string;
  unitName?: string | null;
  ownerName?: string | null;
  ownerId?: string | null;
}) {
  const first = escapeEmailHtml(opts.name.trim().split(/\s+/)[0] || "there");
  const isOwner = opts.role === "OWNER";
  const googleSignIn = Boolean(opts.useGoogleSignIn);
  const loginPath = isOwner ? "/login" : "/portal";
  const loginUrl = appLink(loginPath);
  const googleLoginUrl = appLink("/login");
  const loginLabel = isOwner
    ? googleSignIn
      ? "Open owner sign-in"
      : "Open owner sign in"
    : googleSignIn
      ? "Open renter sign-in"
      : "Open renter portal";

  const plainLines = googleSignIn
    ? isOwner
      ? [
          `Hi ${opts.name.trim().split(/\s+/)[0] || "there"},`,
          "",
          `Your NXRENT owner login for ${opts.workspaceName} is ready.`,
          "",
          `Email: ${opts.to}`,
          `Workspace: ${opts.workspaceName}`,
          "",
          "Sign in with Google using the email above — no password needed.",
          "",
          `Owner sign-in: ${googleLoginUrl}`,
        ]
      : [
          `Hi ${opts.name.trim().split(/\s+/)[0] || "there"},`,
          "",
          `Your renter portal for ${opts.workspaceName}${opts.unitName ? ` (${opts.unitName})` : ""} is ready.`,
          "",
          `Email: ${opts.to}`,
          `Workspace: ${opts.workspaceName}`,
          ...(opts.unitName ? [`Unit: ${opts.unitName}`] : []),
          "",
          "Sign in with Google using the email above — no password needed.",
          "Renter portal access is free. Do not create an owner account or choose a plan.",
          "",
          `Renter sign-in: ${googleLoginUrl}`,
        ]
    : [
        `Hi ${opts.name.trim().split(/\s+/)[0] || "there"},`,
        "",
        isOwner
          ? `Your NXRENT owner login for ${opts.workspaceName} is ready.`
          : `Your renter portal for ${opts.workspaceName}${opts.unitName ? ` (${opts.unitName})` : ""} is ready.`,
        "",
        `Email: ${opts.to}`,
        `Temporary password: ${opts.temporaryPassword}`,
        `Workspace: ${opts.workspaceName}`,
        ...(opts.unitName ? [`Unit: ${opts.unitName}`] : []),
        "",
        ...(!isOwner
          ? ["Renter portal access is free. Do not create an owner account or choose a plan.", ""]
          : []),
        "Sign in with the temporary password above, then change it after your first login.",
        "",
        `${loginLabel}: ${loginUrl}`,
      ];

  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: isOwner
      ? `Your NXRENT owner access for ${opts.workspaceName} is ready`
      : `Your renter portal for ${opts.workspaceName} is ready`,
    type: isOwner ? "welcome" : "tenant_welcome",
    requireSmtp: true,
    text: plainLines.join("\n"),
    html: emailBase({
      title: isOwner ? `Hi ${first} — your owner access is ready` : `Hi ${first} — your portal is ready`,
      preview: isOwner
        ? googleSignIn
          ? `Sign in with Google to manage ${opts.workspaceName}.`
          : `Sign in to manage ${opts.workspaceName}.`
        : googleSignIn
          ? `Sign in with Google to manage invoices at ${opts.workspaceName}.`
          : `Sign in to manage invoices and requests at ${opts.workspaceName}.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          ${
            isOwner
              ? `A marketplace admin created your NXRENT owner login for <strong>${opts.workspaceName}</strong>.`
              : `<strong>${opts.ownerName || "Your salon owner"}</strong> created your renter portal for <strong>${opts.workspaceName}</strong>${opts.unitName ? ` (${opts.unitName})` : ""}.`
          }
        </p>
        ${
          isOwner
            ? ""
            : `<p style="margin:0 0 16px;font-size:14px;color:#475569;line-height:1.7;">
          This is a free renter account, separate from the owner workspace. Do not register for an owner trial or choose a plan.
        </p>`
        }
        ${
          googleSignIn
            ? `
        ${emailMeta([
          ["Email", opts.to],
          ["Sign-in", "Continue with Google"],
          ["Workspace", opts.workspaceName],
          ...(opts.unitName ? [["Unit", opts.unitName]] as [string, string][] : []),
        ])}
        <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          Use the same ${isGoogleConsumerEmail(opts.to) ? "Gmail" : "Google"} address above on the sign-in page. Choose <strong>Continue with Google</strong> — you do not need a temporary password.
        </p>
        ${emailButton(loginLabel, googleLoginUrl)}
      `
            : `
        ${emailMeta([
          ["Email", opts.to],
          ["Temporary password", opts.temporaryPassword || ""],
          ["Workspace", opts.workspaceName],
          ...(opts.unitName ? [["Unit", opts.unitName]] as [string, string][] : []),
        ])}
        <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          Sign in with the temporary password above, then change it after your first login.
        </p>
        ${emailButton(isOwner ? "Open owner sign in" : "Open renter portal", appLink(loginPath))}
      `
        }
      `,
    }),
  });
}

export async function sendAdminStaffAccessEmail(opts: {
  to: string;
  name: string | null;
  temporaryPassword: string;
}) {
  const displayName = opts.name?.trim() || opts.to;
  const first = escapeEmailHtml(displayName.split(/\s+/)[0] || "there");
  const loginUrl = appLink("/login");

  return sendEmail({
    to: opts.to,
    subject: "Your NXRENT marketplace staff account",
    type: "welcome",
    requireSmtp: true,
    text: [
      `Hi ${displayName.split(/\s+/)[0] || "there"},`,
      "",
      "A marketplace admin created your NXRENT staff login.",
      "",
      `Email: ${opts.to}`,
      `Temporary password: ${opts.temporaryPassword}`,
      "",
      "Sign in with the temporary password above, then change it after your first login.",
      "",
      `Staff sign in: ${loginUrl}`,
    ].join("\n"),
    html: emailBase({
      title: `Hi ${first} — your staff access is ready`,
      preview: "Sign in to the NXRENT marketplace admin tools.",
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          A marketplace admin created your NXRENT staff login.
        </p>
        ${emailMeta([
          ["Email", opts.to],
          ["Temporary password", opts.temporaryPassword],
        ])}
        <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          Sign in with the temporary password above, then change it after your first login.
        </p>
        ${emailButton("Open staff sign in", loginUrl)}
      `,
    }),
  });
}

export async function sendTeamInviteEmail(opts: {
  to: string;
  ownerName: string;
  workspaceName: string;
  roleLabel: string;
  acceptUrl: string;
  expiresAt: Date;
  hasExistingOwnerLogin: boolean;
  ownerId?: string | null;
}) {
  const first = escapeEmailHtml(opts.ownerName.trim().split(/\s+/)[0] || "there");
  const googleSignIn = isGoogleConsumerEmail(opts.to);
  const safeEmail = escapeEmailHtml(opts.to.trim());

  const signInHint = googleSignIn
    ? `Open the invite link, then Continue with Google using ${opts.to} (or create an email password).`
    : opts.hasExistingOwnerLogin
      ? `Open the invite link and sign in with this email (Google or password), then accept.`
      : `Open the invite link to create a password login or continue with Google, then join ${opts.workspaceName}.`;

  const plainLines = [
    `${opts.ownerName} invited you to join ${opts.workspaceName} on NXRENT.`,
    "",
    `Invited email: ${opts.to}`,
    `Role: ${opts.roleLabel}`,
    `Accept by: ${opts.expiresAt.toLocaleDateString()}`,
    "",
    signInHint,
    "",
    `Review team invite: ${opts.acceptUrl}`,
  ];

  const htmlSignInBody = googleSignIn
    ? `<p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          Open the invite link below. For <strong>${safeEmail}</strong>, choose <strong>Continue with Google</strong>
          (no password needed), or create an email password on that page to join
          <strong>${escapeEmailHtml(opts.workspaceName)}</strong>.
        </p>`
    : `<p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          ${
            opts.hasExistingOwnerLogin
              ? `Open the invite link and sign in with this email (Google or password) to join ${escapeEmailHtml(opts.workspaceName)}.`
              : `Open the invite link to create your NXRENT login with a password (or Google), then join ${escapeEmailHtml(opts.workspaceName)}. ${first} already invited this email from Team settings.`
          }
        </p>`;

  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `${opts.ownerName} invited you to join ${opts.workspaceName} on NXRENT`,
    type: "team_invite",
    requireSmtp: true,
    text: plainLines.join("\n"),
    html: emailBase({
      title: "You have a team invite waiting.",
      preview: `${opts.ownerName} invited you to join ${opts.workspaceName} on NXRENT.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          <strong>${opts.ownerName}</strong> invited you to join the NXRENT team for
          <strong>${opts.workspaceName}</strong>.
        </p>
        ${emailMeta([
          ["Invited email", opts.to],
          ["Role", opts.roleLabel],
          ["Accept by", opts.expiresAt.toLocaleDateString()],
        ])}
        ${htmlSignInBody}
        ${emailButton("Review team invite", opts.acceptUrl)}
        <p style="margin:18px 0 0;font-size:12px;line-height:1.65;color:#64748b;word-break:break-all;">
          If the button does not open, copy and paste this link into your browser:
          <br />
          <a href="${opts.acceptUrl}" style="color:#2563eb;text-decoration:underline;">${opts.acceptUrl}</a>
        </p>
      `,
    }),
  });
}

/** Primary owner must enter this code to unlock the workspace (SMTP from admin Tools). */
export async function sendOwnerVerificationEmail(opts: {
  to: string;
  ownerName: string;
  code: string;
  expiresHours: number;
  ownerId?: string | null;
}) {
  const first = opts.ownerName.trim().split(/\s+/)[0] || "there";
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `Verify your NXRENT account — code ${opts.code}`,
    type: "owner_verify",
    requireSmtp: true,
    html: emailBase({
      title: "Confirm your email",
      preview: `Your verification code is ${opts.code}. It expires in ${opts.expiresHours} hours.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${first}, use this code to verify your salon owner account and unlock your workspace:
        </p>
        <p style="margin:0 0 8px;font-size:32px;font-weight:800;letter-spacing:0.2em;color:#111827;font-family:ui-monospace,monospace;">
          ${opts.code}
        </p>
        <p style="margin:0 0 16px;font-size:13px;color:#6b7280;line-height:1.6;">
          This code expires in <strong>${opts.expiresHours} hours</strong>. If you did not create an account, you can ignore this message.
        </p>
        ${emailButton("Enter code in the app", appLink("/verify-email"))}
      `,
    }),
  });
}

/** Account security alerts (password/2SV changes and generic notices). */
export async function sendSecurityAlertEmail(opts: {
  to: string;
  name?: string | null;
  subject: string;
  title: string;
  summary: string;
  details?: Array<[string, string]>;
  reviewHref: string;
  secureHref?: string | null;
  ownerId?: string | null;
}) {
  const firstRaw = (opts.name || "").trim().split(/\s+/)[0] || "there";
  const first = escapeEmailHtml(firstRaw);
  const review = appLink(opts.reviewHref.startsWith("/") ? opts.reviewHref : `/${opts.reviewHref}`);
  const securePath = (opts.secureHref || "/forgot-password").trim();
  const secure = appLink(securePath.startsWith("/") ? securePath : `/${securePath}`);
  const detailRows = (opts.details || []).filter(([, v]) => Boolean(v?.trim()));

  const plain = [
    `Hi ${firstRaw},`,
    "",
    opts.summary,
    "",
    ...detailRows.map(([k, v]) => `${k}: ${v}`),
    "",
    `Review security settings: ${review}`,
    `If this wasn’t you: ${secure}`,
  ]
    .filter((line, i, arr) => !(line === "" && arr[i - 1] === ""))
    .join("\n");

  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: opts.subject,
    type: "security_alert",
    requireSmtp: true,
    text: plain,
    html: emailBase({
      title: escapeEmailHtml(opts.title),
      preview: opts.summary.slice(0, 140),
      body: `
        <p style="margin:0 0 14px;font-size:15px;line-height:1.65;color:#334155;">
          Hi ${first},
        </p>
        <p style="margin:0 0 8px;font-size:15px;line-height:1.65;color:#334155;">
          ${escapeEmailHtml(opts.summary)}
        </p>
        ${
          detailRows.length
            ? emailMeta(detailRows.map(([k, v]) => [escapeEmailHtml(k), escapeEmailHtml(v)]))
            : ""
        }
        <div style="margin:12px 0 0;padding:14px 16px;border-radius:12px;background:#fff7ed;border:1px solid #fed7aa;">
          <p style="margin:0;font-size:13px;line-height:1.55;color:#9a3412;">
            If this wasn’t you, secure your account right away — change your password and review remembered browsers.
          </p>
        </div>
        ${emailButton("Review security settings", review)}
        <p style="margin:14px 0 0;font-size:13px;line-height:1.6;color:#64748b;">
          <a href="${secure}" style="color:#2563eb;font-weight:700;text-decoration:none;">This wasn’t me</a>
        </p>
      `,
    }),
  });
}

/** New / unrecognized browser or location sign-in alert (review-first recovery link). */
export async function sendNewSignInAlertEmail(opts: {
  to: string;
  name?: string | null;
  accountEmail: string;
  details: Array<[string, string]>;
  reviewHref: string;
  /** Review page for This wasn’t me (no side effects on open). */
  secureHref: string;
  ownerId?: string | null;
}) {
  const firstRaw = (opts.name || "").trim().split(/\s+/)[0] || "there";
  const first = escapeEmailHtml(firstRaw);
  const review = appLink(opts.reviewHref.startsWith("/") ? opts.reviewHref : `/${opts.reviewHref}`);
  const securePath = opts.secureHref.trim();
  const secure = appLink(securePath.startsWith("/") ? securePath : `/${securePath}`);
  const detailRows = opts.details
    .map(([k, v]) => [k, (v || "").trim() || "Unavailable"] as [string, string])
    .filter(([k]) => Boolean(k));

  const plain = [
    `Hi ${firstRaw},`,
    "",
    "We detected a successful sign-in to your NXRENT Workspace account from a browser or device we haven’t seen before.",
    "",
    `Account: ${opts.accountEmail}`,
    ...detailRows.map(([k, v]) => `${k}: ${v}`),
    "",
    "If this was you:",
    "You’re all set. You can review this sign-in in Account Security.",
    `Review sign-in activity: ${review}`,
    "",
    "If this wasn’t you:",
    "Secure your account to change your password and sign out active sessions.",
    `This wasn’t me: ${secure}`,
    "",
    "Or open NXRENT Workspace and go to Settings → Account Security.",
    "This review link expires in 24 hours and can only be used once to secure your account. Never share it.",
  ].join("\n");

  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: "New sign-in to your NXRENT account",
    type: "security_alert",
    requireSmtp: true,
    text: plain,
    html: emailBase({
      title: "New sign-in detected",
      preview: "New sign-in to your NXRENT Workspace account. Review it or secure your account.",
      body: `
        <p style="margin:0 0 12px;font-size:15px;line-height:1.65;color:#334155;">
          Hi ${first},
        </p>
        <p style="margin:0 0 14px;font-size:15px;line-height:1.65;color:#334155;">
          We detected a successful sign-in to your NXRENT Workspace account from a browser or device we haven’t seen before.
        </p>
        ${emailMeta([
          ["Account", escapeEmailHtml(opts.accountEmail)],
          ...detailRows.map(([k, v]) => [escapeEmailHtml(k), escapeEmailHtml(v)] as [string, string]),
        ])}
        <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin:4px 0 0;">
          <tr>
            <td style="padding:14px 16px;border-radius:12px;background:#f0fdf4;border:1px solid #bbf7d0;">
              <p style="margin:0 0 4px;font-size:12px;font-weight:800;letter-spacing:0.04em;text-transform:uppercase;color:#166534;">
                If this was you
              </p>
              <p style="margin:0;font-size:13px;line-height:1.55;color:#14532d;">
                You’re all set. You can review this sign-in in Account Security.
              </p>
            </td>
          </tr>
          <tr><td style="height:10px;font-size:0;line-height:0;">&nbsp;</td></tr>
          <tr>
            <td style="padding:14px 16px;border-radius:12px;background:#fef2f2;border:1px solid #fecaca;">
              <p style="margin:0 0 4px;font-size:12px;font-weight:800;letter-spacing:0.04em;text-transform:uppercase;color:#991b1b;">
                If this wasn’t you
              </p>
              <p style="margin:0;font-size:13px;line-height:1.55;color:#7f1d1d;">
                Secure your account to change your password and sign out active sessions.
              </p>
            </td>
          </tr>
        </table>
        ${emailButton("This wasn’t me", secure, { background: "#0f172a", margin: "20px 0 0" })}
        <p style="margin:14px 0 0;font-size:13px;line-height:1.6;">
          <a href="${review}" style="color:#2563eb;font-weight:700;text-decoration:underline;">Review sign-in activity</a>
        </p>
        <p style="margin:12px 0 0;font-size:12px;line-height:1.6;color:#64748b;">
          Or open NXRENT Workspace and go to <strong style="color:#334155;">Settings → Account Security</strong>.
        </p>
        <p style="margin:10px 0 0;font-size:12px;line-height:1.55;color:#94a3b8;word-break:break-all;">
          If the button does not open, paste this link into your browser:<br />
          <a href="${secure}" style="color:#64748b;text-decoration:underline;">${secure}</a>
        </p>
        <p style="margin:10px 0 0;font-size:11px;line-height:1.5;color:#94a3b8;">
          Opening this link only shows sign-in details. It does not change your account. The secure action expires in 24 hours and can be completed once.
        </p>
      `,
    }),
  });
}

export async function sendAccountSecuredConfirmationEmail(opts: {
  to: string;
  name?: string | null;
  actions: string[];
  reviewHref: string;
  ownerId?: string | null;
}) {
  const firstRaw = (opts.name || "").trim().split(/\s+/)[0] || "there";
  const first = escapeEmailHtml(firstRaw);
  const review = appLink(opts.reviewHref.startsWith("/") ? opts.reviewHref : `/${opts.reviewHref}`);
  const actions = opts.actions.filter((a) => a.trim());

  const plain = [
    `Hi ${firstRaw},`,
    "",
    "Your NXRENT Workspace account was secured after a reported sign-in.",
    "",
    ...actions.map((a) => `• ${a}`),
    "",
    `Review Account Security: ${review}`,
    "",
    "If you did not do this, contact support immediately.",
  ].join("\n");

  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: "Your NXRENT account was secured",
    type: "security_alert",
    requireSmtp: true,
    text: plain,
    html: emailBase({
      title: "Account secured",
      preview: "Your NXRENT Workspace account was secured after a reported sign-in.",
      body: `
        <p style="margin:0 0 14px;font-size:15px;line-height:1.65;color:#334155;">Hi ${first},</p>
        <p style="margin:0 0 12px;font-size:15px;line-height:1.65;color:#334155;">
          Your NXRENT Workspace account was secured after a reported sign-in.
        </p>
        <ul style="margin:0 0 16px;padding-left:18px;color:#334155;font-size:14px;line-height:1.6;">
          ${actions.map((a) => `<li>${escapeEmailHtml(a)}</li>`).join("")}
        </ul>
        ${emailButton("Open Account Security", review)}
        <p style="margin:14px 0 0;font-size:12px;line-height:1.55;color:#94a3b8;">
          If you did not do this, contact support immediately.
        </p>
      `,
    }),
  });
}

export async function sendPasswordResetEmail(opts: {
  to: string;
  name: string;
  token: string;
  expiresMinutes: number;
  ownerId?: string | null;
  /** Use security lock-down landing (`/secure-account`) instead of generic reset. */
  purpose?: "reset" | "secure";
}) {
  const firstRaw = opts.name.trim().split(/\s+/)[0] || "there";
  const first = escapeEmailHtml(firstRaw);
  const securePurpose = opts.purpose === "secure";
  const path = securePurpose ? "/secure-account" : "/reset-password";
  const resetLink = appLink(`${path}?token=${encodeURIComponent(opts.token)}`);
  const expiryLabel =
    opts.expiresMinutes >= 120
      ? `${Math.round(opts.expiresMinutes / 60)} hours`
      : `${opts.expiresMinutes} minutes`;

  const plainLines = securePurpose
    ? [
        `Hi ${firstRaw},`,
        "",
        "Use this secure link to lock down your NXRENT account (change password and sign out everywhere).",
        "",
        `Secure your account (expires in ${expiryLabel}):`,
        resetLink,
        "",
        "If you did not request this, you can ignore this email.",
      ]
    : [
        `Hi ${firstRaw},`,
        "",
        "We received a request to reset the password for your NXRENT account.",
        "",
        `Reset your password (expires in ${opts.expiresMinutes} minutes):`,
        resetLink,
        "",
        "If you did not request this change, you can ignore this email and your password will stay the same.",
      ];

  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: securePurpose ? "Secure your NXRENT account" : "Reset your NXRENT password",
    type: "password_reset",
    requireSmtp: true,
    text: plainLines.join("\n"),
    html: emailBase({
      title: securePurpose ? "Secure your account" : "Reset your password",
      preview: securePurpose
        ? `Lock down your NXRENT account. This link expires in ${expiryLabel}.`
        : `Use this secure link to reset your NXRENT password. It expires in ${opts.expiresMinutes} minutes.`,
      body: securePurpose
        ? `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${first}, use the secure link below to change your password and sign out every device.
        </p>
        <p style="margin:0 0 16px;font-size:14px;color:#6b7280;line-height:1.7;">
          This link expires in <strong>${escapeEmailHtml(expiryLabel)}</strong> and can only be used once.
        </p>
        ${emailButton("Secure my account", resetLink)}
        <p style="margin:18px 0 0;font-size:13px;color:#6b7280;line-height:1.65;">
          If the button does not open, copy and paste this link into your browser:
        </p>
        <p style="margin:8px 0 0;font-size:12px;line-height:1.65;word-break:break-all;">
          <a href="${resetLink}" style="color:#0f172a;text-decoration:underline;">${resetLink}</a>
        </p>
        <p style="margin:18px 0 0;font-size:13px;color:#6b7280;line-height:1.65;">
          If you did not request this, you can ignore this email.
        </p>
      `
        : `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${first}, we received a request to reset the password for your NXRENT account.
        </p>
        <p style="margin:0 0 16px;font-size:14px;color:#6b7280;line-height:1.7;">
          Use the secure link below to choose a new password. This link expires in
          <strong>${opts.expiresMinutes} minutes</strong>.
        </p>
        ${emailButton("Reset password", resetLink)}
        <p style="margin:18px 0 0;font-size:13px;color:#6b7280;line-height:1.65;">
          If the button does not open, copy and paste this link into your browser:
        </p>
        <p style="margin:8px 0 0;font-size:12px;line-height:1.65;word-break:break-all;color:#2563eb;">
          <a href="${resetLink}" style="color:#2563eb;text-decoration:underline;">${resetLink}</a>
        </p>
        <p style="margin:18px 0 0;font-size:13px;color:#6b7280;line-height:1.65;">
          If you did not request this change, you can ignore this email and your password will stay the same.
        </p>
      `,
    }),
  });
}

/** Invoice created — notify tenant */
export async function sendInvoiceCreatedEmail(opts: {
  to: string;
  tenantName: string;
  ownerName: string;
  salonName: string;
  amount: number;
  dueDate: string | null;
  note: string | null;
  /** When set, CTA opens that invoice in renter payment history (scoped in portal). */
  invoiceId?: string | null;
  ownerId?: string | null;
}) {
  const workspaceName = opts.salonName.trim() || opts.ownerName.trim() || "Your workspace";
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `New invoice from ${workspaceName} — $${opts.amount.toFixed(2)} due`,
    type: "invoice_created",
    html: emailBase({
      title: `You have a new invoice.`,
      preview: `$${opts.amount.toFixed(2)} due from ${workspaceName}.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${opts.tenantName}, ${opts.ownerName} has created a new invoice for your suite at ${workspaceName}.
        </p>
        ${emailMeta([
          ["Amount due", `$${opts.amount.toFixed(2)}`],
          ["Due date", opts.dueDate ? new Date(opts.dueDate).toLocaleDateString() : "No due date set"],
          ...(opts.note ? [["Note", opts.note] as [string, string]] : []),
        ])}
        <p style="margin:16px 0;font-size:14px;color:#475569;line-height:1.7;">
          Sign in with the renter email your salon invited. Renter access is free and does not require an NXRENT plan. If you have not received login details, ask your salon to resend your portal invite.
        </p>
        ${emailButton(
          "Pay in your portal",
          appLink(
            opts.invoiceId?.trim()
              ? `/portal/payments/history?invoice=${encodeURIComponent(opts.invoiceId.trim())}`
              : "/portal/payments",
          ),
        )}
      `,
    }),
  });
}

/** Renter payment received — notify salon owner */
export async function sendOwnerPaymentReceivedEmail(opts: {
  to: string;
  reliableDelivery?: boolean;
  ownerName: string;
  tenantName: string;
  salonName: string;
  amount: number;
  method: string;
  invoiceId?: string | null;
  ownerId?: string | null;
}) {
  const invoiceRef = opts.invoiceId?.trim() ? opts.invoiceId.trim().slice(-8).toUpperCase() : null;
  return sendEmail({
    requireSmtp: opts.reliableDelivery,
    ...(opts.reliableDelivery && opts.invoiceId ? { headers: { "Message-ID": `<owner-payment-${opts.invoiceId}@nxrent.com>` } } : {}),
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `Payment received — $${opts.amount.toFixed(2)} from ${opts.tenantName}`,
    type: "owner_payment_received",
    relatedInvoiceId: opts.invoiceId ?? null,
    html: emailBase({
      title: "Payment received.",
      preview: `${opts.tenantName} paid $${opts.amount.toFixed(2)} (${opts.method}).`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${escapeEmailText(opts.ownerName)}, a renter payment has been recorded for <strong>${escapeEmailText(opts.salonName)}</strong>.
        </p>
        ${emailMeta([
          ["Renter", escapeEmailText(opts.tenantName)],
          ["Amount", `$${opts.amount.toFixed(2)}`],
          ["Method", escapeEmailText(opts.method)],
          ...(invoiceRef ? [["Invoice", `#${invoiceRef}`] as [string, string]] : []),
        ])}
        ${emailButton(
          "View in billing",
          appLink(
            opts.invoiceId?.trim()
              ? `/invoices/history?invoice=${encodeURIComponent(opts.invoiceId.trim())}`
              : "/invoices/history",
          ),
        )}
      `,
    }),
  });
}

/** Invoice paid — confirm to tenant */
export async function sendPaymentConfirmationEmail(opts: {
  to: string;
  reliableDelivery?: boolean;
  tenantName: string;
  salonName: string;
  amount: number;
  method: string;
  receiptCode: string | null;
  /** When set, CTA opens that invoice in renter payment history. */
  invoiceId?: string | null;
  ownerId?: string | null;
}) {
  return sendEmail({
    requireSmtp: opts.reliableDelivery,
    ...(opts.reliableDelivery && opts.invoiceId ? { headers: { "Message-ID": `<renter-receipt-${opts.invoiceId}@nxrent.com>` } } : {}),
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `Payment confirmed — $${opts.amount.toFixed(2)} received`,
    type: "payment_confirmation",
    relatedInvoiceId: opts.invoiceId ?? null,
    html: emailBase({
      title: "Payment confirmed.",
      preview: `$${opts.amount.toFixed(2)} payment recorded for ${opts.salonName}.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${opts.tenantName}, your payment has been recorded. Here are the details:
        </p>
        ${emailMeta([
          ["Amount", `$${opts.amount.toFixed(2)}`],
          ["Method", opts.method],
          ...(opts.receiptCode ? [["Receipt #", opts.receiptCode] as [string, string]] : []),
          ["Salon", opts.salonName],
        ])}
        ${emailButton(
          "View payment history",
          appLink(
            opts.invoiceId?.trim()
              ? `/portal/payments/history?invoice=${encodeURIComponent(opts.invoiceId.trim())}`
              : "/portal/payments/history",
          ),
        )}
      `,
    }),
  });
}

function escapeEmailText(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Payment failed — notify tenant to retry */
export async function sendPaymentFailedEmail(opts: {
  to: string;
  tenantName: string;
  salonName: string;
  amount: number;
  invoiceId?: string | null;
  ownerId?: string | null;
}) {
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `Payment failed — action required for $${opts.amount.toFixed(2)}`,
    type: "payment_failed",
    html: emailBase({
      title: "Your payment did not go through.",
      preview: `Your $${opts.amount.toFixed(2)} payment to ${opts.salonName} was declined.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${escapeEmailText(opts.tenantName)}, your recent payment attempt did not go through. Please visit your renter portal to update your payment method or try again.
        </p>
        ${emailMeta([
          ["Amount", `$${opts.amount.toFixed(2)}`],
          ["Salon", escapeEmailText(opts.salonName)],
        ])}
        ${emailButton(
          "Pay in your portal",
          appLink(
            opts.invoiceId?.trim()
              ? `/portal/payments/history?invoice=${encodeURIComponent(opts.invoiceId.trim())}`
              : "/portal/payments",
          ),
        )}
      `,
    }),
  });
}

/** New message — email fallback for owner↔tenant messages */
export async function sendNewMessageEmail(opts: {
  to: string;
  recipientName: string;
  senderLabel: string;
  body: string;
  portalHref: string;
  ownerId?: string | null;
}) {
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `New message from ${escapeEmailText(opts.senderLabel)}`,
    type: "new_message",
    html: emailBase({
      title: "You have a new message.",
      preview: `${opts.senderLabel} sent you a message.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${escapeEmailText(opts.recipientName)}, <strong>${escapeEmailText(opts.senderLabel)}</strong> sent you a message.
        </p>
        <div style="margin:0 0 16px;padding:16px;background:#f9fafb;border-radius:10px;font-size:14px;color:#374151;line-height:1.65;white-space:pre-wrap;">${escapeEmailText(opts.body.slice(0, 800))}</div>
        ${emailButton("Reply in portal", opts.portalHref)}
      `,
    }),
  });
}

/** Lease ending soon — prompt renter to confirm renew vs move-out (cron + first window day). */
export async function sendLeaseRenewalPromptToTenantEmail(opts: {
  to: string;
  tenantName: string;
  salonName: string;
  suiteName: string;
  leaseEndsAt: Date;
  ownerId?: string | null;
}) {
  const endStr = opts.leaseEndsAt.toLocaleDateString();
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `Lease ending ${endStr}: confirm your renewal plans`,
    type: "lease_renewal_prompt",
    html: emailBase({
      title: "Please confirm your lease plans",
      preview: `Your lease for ${opts.suiteName} ends on ${endStr}.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${escapeEmailText(opts.tenantName)}, your lease for <strong>${escapeEmailText(opts.suiteName)}</strong> at <strong>${escapeEmailText(opts.salonName)}</strong> ends on <strong>${escapeEmailText(endStr)}</strong>.
        </p>
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Please open your renter portal and let the salon know whether you would like to renew or plan to move out. Your response helps the team prepare the next agreement, schedule follow-up, or plan suite availability.
        </p>
        ${emailButton("Confirm plans", appLink("/portal"))}
      `,
    }),
  });
}

/** Renter chose renew or decline — notify salon owner. */
export async function sendOwnerLeaseRenewalDecisionEmail(opts: {
  to: string;
  ownerName: string;
  tenantName: string;
  suiteName: string;
  intent: "RENEW" | "DECLINE";
  leaseEndsAt: Date;
  ownerId?: string | null;
}) {
  const endStr = opts.leaseEndsAt.toLocaleDateString();
  const decision =
    opts.intent === "RENEW"
      ? "would like to <strong>renew</strong>"
      : "plans to <strong>move out instead of renewing</strong>";
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject:
      opts.intent === "RENEW"
        ? `${escapeEmailText(opts.tenantName)} wants to renew: lease ends ${endStr}`
        : `${escapeEmailText(opts.tenantName)} plans to move out: lease ends ${endStr}`,
    type: "lease_renewal_decision",
    html: emailBase({
      title: opts.intent === "RENEW" ? "Renter wants to renew" : "Renter plans to move out",
      preview: `${opts.tenantName} submitted a lease decision for ${endStr}.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${escapeEmailText(opts.ownerName)}, <strong>${escapeEmailText(opts.tenantName)}</strong> (${escapeEmailText(opts.suiteName)}) ${decision}.
        </p>
        ${emailMeta([["Lease ends", endStr]])}
        ${emailButton("View renewals", appLink("/tenants/renewals"))}
      `,
    }),
  });
}

/** Work order submitted — notify owner */
export async function sendWorkOrderSubmittedEmail(opts: {
  to: string;
  ownerName: string;
  tenantName: string;
  suiteName: string;
  title: string;
  description: string;
  priority: string;
  ownerId?: string | null;
}) {
  const priorityColors: Record<string, string> = {
    URGENT: "#ef4444",
    HIGH: "#f59e0b",
    MEDIUM: "#6b7280",
    LOW: "#9ca3af",
  };
  const priorityLabels: Record<string, string> = {
    URGENT: "Urgent",
    HIGH: "High",
    MEDIUM: "Medium",
    LOW: "Low",
  };
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `New maintenance request — ${opts.title} (${priorityLabels[opts.priority] ?? opts.priority})`,
    type: "work_order_submitted",
    html: emailBase({
      title: "New maintenance request.",
      preview: `${opts.tenantName} submitted a maintenance request: ${opts.title}`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${opts.ownerName}, <strong>${opts.tenantName}</strong> submitted a new maintenance request for <strong>${opts.suiteName}</strong>.
        </p>
        ${emailMeta([
          ["Title", opts.title],
          ["Priority", `<span style="color:${priorityColors[opts.priority] ?? "#6b7280"};font-weight:700;">${priorityLabels[opts.priority] ?? opts.priority}</span>`],
          ["Suite", opts.suiteName],
        ])}
        <p style="margin:16px 0 0;padding:16px;background:#f9fafb;border-radius:10px;font-size:14px;color:#374151;line-height:1.65;">${opts.description}</p>
        ${emailButton("Review in dashboard", appLink("/maintenance"))}
      `,
    }),
  });
}

/** Work order status updated — notify tenant */
export async function sendWorkOrderUpdateEmail(opts: {
  to: string;
  tenantName: string;
  title: string;
  status: string;
  internalNote: string | null;
  ownerId?: string | null;
}) {
  const statusLabels: Record<string, string> = {
    OPEN: "Open",
    IN_PROGRESS: "In Progress",
    WAITING_ON_TENANT: "Waiting on you",
    COMPLETED: "Completed",
  };
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `Maintenance update — ${opts.title}`,
    type: "work_order_update",
    html: emailBase({
      title: "Maintenance request updated.",
      preview: `Your request "${opts.title}" has been updated.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${opts.tenantName}, your maintenance request has been updated.
        </p>
        ${emailMeta([
          ["Request", opts.title],
          ["New status", statusLabels[opts.status] ?? opts.status],
        ])}
        ${
          opts.internalNote
            ? `<div style="margin:16px 0 0;padding:16px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;">
            <p style="margin:0 0 6px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#22c55e;">Note from your owner</p>
            <p style="margin:0;font-size:14px;color:#374151;line-height:1.65;">${opts.internalNote}</p>
          </div>`
            : ""
        }
        ${emailButton("View in your portal", appLink("/portal/maintenance"))}
      `,
    }),
  });
}

/** Work order opened by owner for a tenant — notify tenant */
export async function sendWorkOrderAssignedEmail(opts: {
  to: string;
  tenantName: string;
  salonName: string;
  title: string;
  description: string;
  priority: string;
  ownerId?: string | null;
}) {
  const priorityLabels: Record<string, string> = {
    URGENT: "Urgent",
    HIGH: "High",
    MEDIUM: "Medium",
    LOW: "Low",
  };
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `Maintenance request opened for you — ${escapeEmailText(opts.title)}`,
    type: "work_order_assigned",
    html: emailBase({
      title: "A maintenance request has been opened.",
      preview: `${opts.salonName} opened a work order for you: ${opts.title}`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${escapeEmailText(opts.tenantName)}, <strong>${escapeEmailText(opts.salonName)}</strong> has opened a maintenance request on your behalf.
        </p>
        ${emailMeta([
          ["Title", escapeEmailText(opts.title)],
          ["Priority", priorityLabels[opts.priority] ?? opts.priority],
        ])}
        <p style="margin:16px 0 0;padding:16px;background:#f9fafb;border-radius:10px;font-size:14px;color:#374151;line-height:1.65;">${escapeEmailText(opts.description)}</p>
        ${emailButton("View in your portal", appLink("/portal/maintenance"))}
      `,
    }),
  });
}

/** Support ticket reply — notify the recipient */
export async function sendSupportReplyEmail(opts: {
  to: string;
  recipientName: string;
  ticketId: string;
  ticketNumber: string;
  subject: string;
  replyBody: string;
  authorRole: string;
  ctaHref?: string | null;
  ctaLabel?: string | null;
  ownerId?: string | null;
}) {
  const cfg = await getSmtpConfig();
  const fromLabel = opts.authorRole === "ADMIN" ? "NXRENT Support" : "Your owner";
  const subjectLine = supportEmailSubjectLine(opts.ticketNumber, opts.subject, "reply");
  const replyTo = buildSupportReplyToAddress(opts.ticketNumber, cfg.fromEmail);
  let messageIdHost = "nxrent.com";
  try {
    messageIdHost = new URL(APP_URL).host || messageIdHost;
  } catch {
    /* keep default */
  }
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: subjectLine,
    replyTo: replyTo ?? undefined,
    relatedTicketId: opts.ticketId,
    headers: {
      "Message-ID": `<support-${opts.ticketId}@${messageIdHost}>`,
    },
    type: "support_reply",
    html: emailBase({
      title: `New reply on your support ticket.`,
      preview: `${fromLabel} replied to your support ticket.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${opts.recipientName}, ${fromLabel} has replied to your support ticket: <strong>${opts.subject}</strong>
        </p>
        <div style="margin:16px 0;padding:16px;background:#f9fafb;border-left:3px solid #22d98a;border-radius:0 10px 10px 0;font-size:14px;color:#374151;line-height:1.65;">${opts.replyBody}</div>
        ${
          opts.ctaHref
            ? emailButton(opts.ctaLabel || "View ticket", opts.ctaHref)
            : `<p style="margin:16px 0 0;font-size:13px;color:#6b7280;line-height:1.7;">Reply to this email to add your message to ticket <strong>#${opts.ticketNumber}</strong>.</p>`
        }
      `,
    }),
  });
}

/** Support ticket closed — notify requester (manual close or 24h auto-close). */
export async function sendSupportTicketClosedEmail(opts: {
  to: string;
  recipientName: string;
  ticketId: string;
  ticketNumber: string;
  subject: string;
  reason: "manual" | "auto_no_response";
  ownerId?: string | null;
  ctaHref?: string | null;
}) {
  const cfg = await getSmtpConfig();
  const subjectLine = supportEmailSubjectLine(opts.ticketNumber, opts.subject, "reply");
  const replyTo = buildSupportReplyToAddress(opts.ticketNumber, cfg.fromEmail);
  const isAuto = opts.reason === "auto_no_response";
  const detail = isAuto
    ? "We have not received a reply from you in the last 24 hours, so this ticket was closed automatically. If you still need help, reply to this email or open a new message from your portal and we will reopen your ticket."
    : "This support ticket has been marked closed. If you still need help, reply to this email or visit your support page and we can reopen the conversation.";

  let messageIdHost = "nxrent.com";
  try {
    messageIdHost = new URL(APP_URL).host || messageIdHost;
  } catch {
    /* keep default */
  }

  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `${subjectLine.replace(/^Re: /i, "")} — Closed`,
    replyTo: replyTo ?? undefined,
    relatedTicketId: opts.ticketId,
    headers: {
      "Message-ID": `<support-${opts.ticketId}@${messageIdHost}>`,
    },
    type: "support_ticket_closed",
    html: emailBase({
      title: isAuto ? "Your support ticket was closed." : "Your support ticket is closed.",
      preview: `Ticket #${opts.ticketNumber}: ${opts.subject}`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${escapeEmailText(opts.recipientName)}, ${detail}
        </p>
        <p style="margin:0 0 8px;font-size:13px;color:#6b7280;line-height:1.6;">
          Ticket <strong>#${escapeEmailText(opts.ticketNumber)}</strong> · ${escapeEmailText(opts.subject)}
        </p>
        ${
          opts.ctaHref
            ? emailButton("View support", appLink(opts.ctaHref))
            : `<p style="margin:16px 0 0;font-size:13px;color:#6b7280;line-height:1.7;">Reply to this email to continue on ticket <strong>#${escapeEmailText(opts.ticketNumber)}</strong>.</p>`
        }
      `,
    }),
  });
}

/** Sales walkthrough booked — guest confirmation + staff alert. */
export async function sendSalesMeetingBookedEmails(opts: {
  guestName: string;
  guestEmail: string;
  startAt: Date;
  endAt: Date;
  timezone: string;
  teamsJoinUrl?: string | null;
  bookingId: string;
  manageUrl: string;
}) {
  const when = new Intl.DateTimeFormat("en-US", {
    timeZone: opts.timezone,
    weekday: "long",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(opts.startAt);

  const joinBlock = opts.teamsJoinUrl
    ? emailButton("Join Microsoft Teams", opts.teamsJoinUrl)
    : `<p style="margin:16px 0 0;font-size:14px;color:#6b7280;line-height:1.65;">Your Teams join link will arrive shortly — or reply to this email if you need it sooner.</p>`;

  const guest = await sendEmail({
    to: opts.guestEmail,
    subject: `NXRENT walkthrough — ${when}`,
    type: "sales_meeting_booked_guest",
    html: emailBase({
      title: "You're booked.",
      preview: `NXRENT walkthrough on ${when}`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${escapeEmailText(opts.guestName.split(/\s+/)[0] || "there")}, your NXRENT walkthrough is confirmed for <strong>${escapeEmailText(when)}</strong>.
        </p>
        ${joinBlock}
        <p style="margin:18px 0 0;font-size:13px;color:#6b7280;line-height:1.65;">
          Need to reschedule? Reply to this email and we’ll find another time.
        </p>
      `,
    }),
  });

  const staff = await sendEmail({
    to: ADMIN_SUPPORT_INBOX_EMAIL,
    subject: `Call booked — ${opts.guestName} · ${when}`,
    type: "sales_meeting_booked_staff",
    html: emailBase({
      title: "New sales call booked",
      preview: `${opts.guestName} · ${when}`,
      body: `
        ${emailMeta([
          ["Guest", escapeEmailHtml(opts.guestName)],
          ["Email", escapeEmailHtml(opts.guestEmail)],
          ["When", escapeEmailHtml(when)],
          ["Teams", opts.teamsJoinUrl ? "Ready" : "Pending Graph / retry in Meetings"],
        ])}
        ${opts.teamsJoinUrl ? emailButton("Open Teams meeting", opts.teamsJoinUrl) : ""}
        ${emailButton("Open Meetings", opts.manageUrl)}
      `,
    }),
  });

  return { guest, staff };
}

/** Referral invite — invite a salon owner */
export async function sendReferralInviteEmail(opts: {
  to: string;
  referrerName: string;
  salonName: string;
  discountAmount: number;
  inviteCode: string;
  ownerId?: string | null;
}) {
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `${opts.referrerName} invited you to NXRENT — $${opts.discountAmount} off your first month`,
    type: "referral_invite",
    html: emailBase({
      title: `You've been invited to NXRENT.`,
      preview: `${opts.referrerName} from ${opts.salonName} thinks NXRENT would be a great fit for your salon.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          <strong>${opts.referrerName}</strong> from <strong>${opts.salonName}</strong> invited you to try NXRENT — the rental management platform built for salon suite operators.
        </p>
        ${emailMeta([
          ["Your discount", `$${opts.discountAmount} off your first month`],
          ["Invite code", `<strong>${opts.inviteCode}</strong>`],
        ])}
        <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          Automate booth rent collection, manage leases, and give your renters a portal to pay invoices — starting at $33/mo with a 7-day free trial.
        </p>
        ${emailButton(`Claim your discount →`, siteLink(`/register?ref=${opts.inviteCode}`))}
      `,
    }),
  });
}

/** Workspace billing trial lifecycle (7-day trial from signup). Cron sends when SMTP is enabled. */
export async function sendOwnerBillingTrialEmail(opts: {
  to: string;
  variant: "3d" | "1d" | "ended";
  ownerName: string;
  salonName: string;
  planLabel: string;
  trialEndsAt: Date;
  ownerId?: string | null;
}) {
  const first = opts.ownerName.trim().split(/\s+/)[0] || "there";
  const salon = opts.salonName.trim() || "your workspace";
  const ends = opts.trialEndsAt.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

  if (opts.variant === "3d") {
    return sendEmail({
      ownerId: opts.ownerId,
      to: opts.to,
      subject: `Your NXRENT trial ends in 3 days — ${salon}`,
      type: "owner_trial_reminder_3d",
      html: emailBase({
        title: `Hi ${first} — your trial is winding down`,
        preview: `Three days left on your NXRENT workspace trial for ${salon}.`,
        body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Your <strong>${salon}</strong> workspace is still in its free trial. In <strong>3 days</strong>, the trial period ends and your NXRENT plan billing can begin.
        </p>
        ${emailMeta([
          ["Plan", opts.planLabel],
          ["Trial ends", ends],
        ])}
        <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          Add a payment method in Settings so renewals are uninterrupted. You can review what happens after the trial on the Billing page.
        </p>
        ${emailOwnerBillingAccessCta({ to: opts.to })}
      `,
      }),
    });
  }

  if (opts.variant === "1d") {
    return sendEmail({
      ownerId: opts.ownerId,
      to: opts.to,
      subject: `Your NXRENT trial ends tomorrow — ${salon}`,
      type: "owner_trial_reminder_1d",
      html: emailBase({
        title: `Hi ${first} — one day left on your trial`,
        preview: `Your NXRENT trial for ${salon} ends tomorrow.`,
        body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Your free trial for <strong>${salon}</strong> ends <strong>tomorrow</strong> (${ends}). After that, your workspace subscription can renew according to your plan.
        </p>
        ${emailMeta([
          ["Plan", opts.planLabel],
          ["Trial ends", ends],
        ])}
        <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          If you have not added a card yet, open Billing in Settings to connect payment before the trial lapses.
        </p>
        ${emailOwnerBillingAccessCta({ to: opts.to })}
      `,
      }),
    });
  }

  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `Your NXRENT trial has ended — ${salon}`,
    type: "owner_trial_ended",
    html: emailBase({
      title: `Hi ${first} — your trial has ended`,
      preview: `Your NXRENT workspace trial for ${salon} is over; subscription billing may apply.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          The free trial for <strong>${salon}</strong> has ended as of <strong>${ends}</strong>. Your <strong>${opts.planLabel}</strong> subscription can now bill on its normal cadence when a payment method is on file.
        </p>
        ${emailMeta([
          ["Plan", opts.planLabel],
          ["Trial ended", ends],
        ])}
        <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          If no paid subscription is active after trial, workspaces can be suspended until billing is current. If you have referral credit months banked, apply a free month from Billing before the renewal is due.
        </p>
        ${emailOwnerBillingAccessCta({ to: opts.to })}
      `,
    }),
  });
}

/** Trial onboarding: missing suites and/or payment processor after signup. */
export async function sendOwnerTrialSetupNudgeEmail(opts: {
  to: string;
  variant: "3d" | "6d";
  ownerName: string;
  salonName: string;
  missingSuite: boolean;
  missingProcessor: boolean;
  ownerId?: string | null;
}) {
  const first = opts.ownerName.trim().split(/\s+/)[0] || "there";
  const salon = opts.salonName.trim() || "your workspace";
  const dayLabel = opts.variant === "6d" ? "6 days" : "3 days";
  const gaps: string[] = [];
  if (opts.missingSuite) gaps.push("add at least one suite/space");
  if (opts.missingProcessor) gaps.push("connect Stripe or Square for online rent");
  const gapSentence = gaps.length ? gaps.join(" and ") : "finish your setup checklist";

  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `Quick setup for ${salon} — day ${opts.variant === "6d" ? "6" : "3"} of your trial`,
    type: `owner_trial_setup_nudge_${opts.variant}`,
    html: emailBase({
      title: `Hi ${first} — ${dayLabel} into your trial`,
      preview: `Finish setup for ${salon}: ${gapSentence}.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Your <strong>${escapeEmailHtml(salon)}</strong> workspace is still in its free trial. To collect rent and list spaces, please <strong>${escapeEmailHtml(gapSentence)}</strong>.
        </p>
        ${emailMeta([
          ["Missing spaces", opts.missingSuite ? "Yes — add a suite under Locations" : "No"],
          ["Payment processor", opts.missingProcessor ? "Yes — connect in Settings → Providers" : "Ready"],
        ])}
        <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          Most owners finish these two steps in under 15 minutes.
        </p>
        ${emailButton("Open locations", appLink("/locations"))}
        ${emailButton("Connect payments", appLink("/settings?tab=providers"))}
      `,
    }),
  });
}

/** Guided sandbox drip: day 1 / 3 / 6 while unconverted. */
export async function sendSandboxDripEmail(opts: {
  to: string;
  variant: "1d" | "3d" | "6d";
  ownerName: string;
  salonName: string;
  daysLeft: number;
  ownerId?: string | null;
}) {
  const first = opts.ownerName.trim().split(/\s+/)[0] || "there";
  const salon = opts.salonName.trim() || "your demo";
  const subjects = {
    "1d": `Your ${salon} live demo is waiting`,
    "3d": `Still exploring ${salon}?`,
    "6d": `${opts.daysLeft} day${opts.daysLeft === 1 ? "" : "s"} left on your NXRENT demo`,
  } as const;
  const bodies = {
    "1d": `You opened a live NXRENT preview of <strong>${escapeEmailHtml(salon)}</strong>. Jump back in for a quick look, then create your own workspace when you’re ready for a free 7-day trial.`,
    "3d": `Your demo for <strong>${escapeEmailHtml(salon)}</strong> is still open. Try a rent reminder, approve a work order, or check renewal alerts — then create your workspace to set up your salon.`,
    "6d": `Your demo for <strong>${escapeEmailHtml(salon)}</strong> expires soon (${opts.daysLeft} day${opts.daysLeft === 1 ? "" : "s"} left). Create your workspace to start a real 7-day free trial.`,
  } as const;

  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: subjects[opts.variant],
    type: `sandbox_drip_${opts.variant}`,
    html: emailBase({
      title: `Hi ${first}`,
      preview: subjects[opts.variant],
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          ${bodies[opts.variant]}
        </p>
        ${emailButton("Open live demo", appLink("/dashboard"))}
        ${emailButton("Create My Workspace", appLink("/dashboard"))}
      `,
    }),
  });
}

/** NXRENT workspace plan payment receipt (Stripe subscription or one-time renewal). */
export async function sendOwnerSubscriptionPaymentReceiptEmail(opts: {
  to: string;
  ownerName: string;
  salonName: string;
  planLabel: string;
  amountUsd: number;
  paidAt: Date;
  stripeInvoiceId?: string | null;
  invoiceNumber?: string | null;
  nextBillDate?: Date | null;
  ownerId: string;
  /** Embedded in subject for EmailLog dedupe (e.g. [NXRENT#in_xxx]). */
  subjectKey?: string | null;
}) {
  const first = opts.ownerName.trim().split(/\s+/)[0] || "there";
  const salon = opts.salonName.trim() || "your workspace";
  const amount = opts.amountUsd.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  });
  const paidOn = opts.paidAt.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const nextBill = opts.nextBillDate
    ? opts.nextBillDate.toLocaleDateString("en-US", {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      })
    : null;

  const dedupeKey = opts.subjectKey?.trim() || "";
  const subject = dedupeKey
    ? `${dedupeKey} NXRENT payment receipt — ${amount}`
    : `NXRENT payment receipt — ${amount} for ${salon}`;

  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject,
    type: "owner_subscription_receipt",
    html: emailBase({
      title: "Payment received — thank you.",
      preview: `${amount} received for your ${opts.planLabel} plan.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${escapeEmailHtml(first)} — we received your NXRENT subscription payment for <strong>${escapeEmailHtml(salon)}</strong>.
        </p>
        ${emailMeta([
          ["Plan", opts.planLabel],
          ["Amount paid", amount],
          ["Paid on", paidOn],
          ...(opts.invoiceNumber ? [["Invoice #", opts.invoiceNumber] as [string, string]] : []),
          ...(nextBill ? [["Next renewal", nextBill] as [string, string]] : []),
        ])}
        <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          Keep this email for your records. You can review billing history and update your payment method in Settings.
        </p>
        ${emailOwnerBillingAccessCta({ to: opts.to, buttonLabel: "Open billing in Settings", billingHint: true })}
      `,
    }),
  });
}

/** NXRENT workspace plan renewal pre-due notice (configurable days before charge in Admin → Billing → Plans). */
export async function sendOwnerSubscriptionPreDueEmail(opts: {
  to: string;
  ownerName: string;
  salonName: string;
  planLabel: string;
  planPriceUsd: number;
  amountUsd: number;
  dueDate: Date;
  /** Calendar days until renewal for this owner (0 = today, 1 = tomorrow, …). */
  daysUntil: number;
  ownerId?: string | null;
  customSubject?: string | null;
  customBody?: string | null;
}) {
  const first = opts.ownerName.trim().split(/\s+/)[0] || "there";
  const salon = opts.salonName.trim() || "your workspace";
  const due = opts.dueDate.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const amount = opts.amountUsd.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  });
  const timing = formatOwnerPlanRenewalTiming(opts.daysUntil);

  const mergeTags: Record<string, string> = {
    ownerName: opts.ownerName,
    salonName: salon,
    planLabel: opts.planLabel,
    dueDate: due,
    amountUsd: amount,
    daysUntil: String(opts.daysUntil),
    daysBeforeDue: String(opts.daysUntil),
    renewalTiming: timing,
  };

  const applyTags = (template: string) =>
    template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => mergeTags[key] ?? `{{${key}}}`);

  const defaultSubject = ownerPlanRenewalEmailSubject(opts.daysUntil, salon);
  const subject = opts.customSubject?.trim() ? applyTags(opts.customSubject) : defaultSubject;

  const defaultBody = `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${first} — your <strong>${salon}</strong> workspace is on the <strong>${opts.planLabel}</strong> plan.
          Your NXRENT subscription renews <strong>${timing}</strong> (${due}).
        </p>
        ${emailMeta([
          ["Plan", opts.planLabel],
          ["Renewal date", due],
          ["Estimated charge", amount],
        ])}
        <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          Review billing details or update your payment method in Settings before the renewal runs.
        </p>
        ${emailOwnerBillingAccessCta({ to: opts.to })}
      `;

  const bodyHtml = opts.customBody?.trim()
    ? `<div style="font-size:15px;color:#374151;line-height:1.7;">${applyTags(opts.customBody).replace(/\n/g, "<br />")}</div>${emailOwnerBillingAccessCta({ to: opts.to })}`
    : defaultBody;

  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject,
    type: "owner_subscription_pre_due",
    html: emailBase({
      title: `Hi ${first} — plan renewal ${timing}`,
      preview: `Your NXRENT ${opts.planLabel} subscription renews ${timing} (${due}).`,
      body: bodyHtml,
    }),
  });
}

/** Annual join-date thank-you to workspace owners (platform). Cron + admin template. */
export async function sendNxrentOwnerAnniversaryEmail(opts: {
  to: string;
  ownerName: string;
  bodyText: string;
  ownerId?: string | null;
}) {
  const first = opts.ownerName.trim().split(/\s+/)[0] || "there";
  const safeFirst = escapeEmailHtml(first);
  const chunks = opts.bodyText
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const blocks =
    chunks.length > 0
      ? chunks
          .map(
            (p) =>
              `<p style="margin:0 0 14px;font-size:15px;color:#374151;line-height:1.7;">${escapeEmailHtml(p).replace(/\n/g, "<br/>")}</p>`,
          )
          .join("")
      : `<p style="margin:0 0 14px;font-size:15px;color:#374151;line-height:1.7;">${escapeEmailHtml(opts.bodyText.trim())}</p>`;

  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: "Thank you for another year with us",
    type: "nxrent_owner_anniversary",
    html: emailBase({
      title: `Hi ${safeFirst}`,
      preview: "A note of thanks on your workspace anniversary.",
      body: `
        ${blocks}
        <p style="margin:20px 0 0;font-size:14px;color:#6b7280;line-height:1.7;">
          Here’s to another great year for you and your renters.
        </p>
        ${emailButton("Open your dashboard", appLink("/dashboard"))}
      `,
    }),
  });
}

/** Weekly owner summary (Growth+). Cron sends when SMTP is enabled. */
export async function sendOwnerWeeklyDigestEmail(opts: {
    to: string;
    ownerName: string;
    salonName: string;
    overdueCount: number;
    openInvoices: number;
    renewalsNextAlertWindow: number;
    leaseAlertWindowDays: number;
    openWorkOrders: number;
    openSupportTickets?: number;
    includeInvoices?: boolean;
    includeRenewals?: boolean;
    includeWorkOrders?: boolean;
    includeSupportTickets?: boolean;
    ownerId?: string | null;
  }) {
  const rows: [string, string][] = [];
  if (opts.includeInvoices !== false) {
    rows.push(["Overdue invoices", String(opts.overdueCount)]);
    rows.push(["Open invoices (pending / overdue)", String(opts.openInvoices)]);
  }
  if (opts.includeRenewals !== false) {
    rows.push([`Leases ending in ${opts.leaseAlertWindowDays} days`, String(opts.renewalsNextAlertWindow)]);
  }
  if (opts.includeWorkOrders !== false) {
    rows.push(["Open work orders", String(opts.openWorkOrders)]);
  }
  if (opts.includeSupportTickets) {
    rows.push(["Open support tickets", String(opts.openSupportTickets ?? 0)]);
  }
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `NXRENT weekly summary · ${opts.salonName}`,
    type: "owner_weekly_digest",
    html: emailBase({
      title: "Your weekly portfolio summary",
      preview: rows.length ? rows.map(([label, value]) => `${value} ${label.toLowerCase()}`).join(", ") : "Your selected weekly summary is ready.",
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${opts.ownerName}, here is a snapshot of <strong>${opts.salonName}</strong> as of this week.
        </p>
          ${emailMeta(rows.length ? rows : [["Summary", "No sections selected"]])}
        <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          Log in to collect payments, message renters, and clear maintenance items.
        </p>
        ${emailButton("Open dashboard", appLink("/dashboard"))}
      `,
    }),
  });
}

/* ─── Dunning email sequences ────────────────────────────────── */

/** Pre-due reminder: sent N days before an invoice is due. */
export async function sendDunningPreDueReminderEmail(opts: {
  to: string;
  tenantName: string;
  salonName: string;
  amount: number;
  dueDate: string;
  invoiceId: string;
  daysUntilDue: number;
  /** Optional custom subject line from owner email template config. */
  subjectOverride?: string;
  /** Optional custom plain-text body from owner email template config. */
  bodyOverride?: string;
  ownerId?: string | null;
}) {
  const defaultSubject = `Reminder: $${opts.amount.toFixed(2)} due in ${opts.daysUntilDue} day${opts.daysUntilDue === 1 ? "" : "s"} — ${opts.salonName}`;
  return sendEmail({
    ownerId: opts.ownerId,
    relatedInvoiceId: opts.invoiceId,
    to: opts.to,
    subject: opts.subjectOverride ?? defaultSubject,
    type: "dunning_pre_due",
    html: emailBase({
      title: "Payment due soon",
      preview: `$${opts.amount.toFixed(2)} is due in ${opts.daysUntilDue} day${opts.daysUntilDue === 1 ? "" : "s"} at ${opts.salonName}.`,
      body: opts.bodyOverride
        ? `<p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;white-space:pre-wrap;">${escapeEmailHtml(opts.bodyOverride)}</p>`
        : `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${escapeEmailHtml(opts.tenantName)}, this is a friendly reminder that an invoice at <strong>${escapeEmailHtml(opts.salonName)}</strong> is coming up soon.
        </p>
        ${emailMeta([
          ["Amount due", `$${opts.amount.toFixed(2)}`],
          ["Due date", new Date(opts.dueDate).toLocaleDateString()],
          ["Days remaining", String(opts.daysUntilDue)],
        ])}
        <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          Pay early to avoid any late fees. Sign in with your free renter account; you do not need an NXRENT plan. If you do not have login details, ask your salon to resend your portal invite.
        </p>
        ${emailButton("Pay now", appLink(`/portal/payments/history?invoice=${encodeURIComponent(opts.invoiceId)}`))}
      `,
    }),
  });
}

/** Post-due reminder stage 1, 2, or 3 (escalating tone). */
export async function sendDunningOverdueReminderEmail(opts: {
  to: string;
  tenantName: string;
  salonName: string;
  amount: number;
  dueDate: string;
  invoiceId: string;
  daysPastDue: number;
  stage: 1 | 2 | 3;
  /** Optional custom subject line from owner email template config. */
  subjectOverride?: string;
  /** Optional custom plain-text body from owner email template config. */
  bodyOverride?: string;
  ownerId?: string | null;
}) {
  const urgency =
    opts.stage === 1
      ? "overdue"
      : opts.stage === 2
        ? "still outstanding"
        : "final notice";
  const subjectPrefix =
    opts.stage === 3 ? "Final notice" : opts.stage === 2 ? "2nd notice" : "Invoice overdue";

  const defaultSubject = `${subjectPrefix}: $${opts.amount.toFixed(2)} ${urgency} at ${opts.salonName}`;
  return sendEmail({
    ownerId: opts.ownerId,
    relatedInvoiceId: opts.invoiceId,
    to: opts.to,
    subject: opts.subjectOverride ?? defaultSubject,
    type: `dunning_overdue_stage${opts.stage}`,
    html: emailBase({
      title: opts.stage === 3 ? "Final payment notice" : "Invoice overdue",
      preview: `$${opts.amount.toFixed(2)} is ${urgency} by ${opts.daysPastDue} day${opts.daysPastDue === 1 ? "" : "s"} at ${opts.salonName}.`,
      body: opts.bodyOverride
        ? `<p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;white-space:pre-wrap;">${escapeEmailHtml(opts.bodyOverride)}</p>`
        : `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${escapeEmailHtml(opts.tenantName)},
          ${opts.stage === 1
            ? `your invoice at <strong>${escapeEmailHtml(opts.salonName)}</strong> is now past due.`
            : opts.stage === 2
              ? `your invoice at <strong>${escapeEmailHtml(opts.salonName)}</strong> remains unpaid. Please settle this balance as soon as possible to avoid further action.`
              : `this is a final notice from <strong>${escapeEmailHtml(opts.salonName)}</strong>. Your overdue balance requires immediate attention.`
          }
        </p>
        ${emailMeta([
          ["Amount due", `$${opts.amount.toFixed(2)}`],
          ["Original due date", new Date(opts.dueDate).toLocaleDateString()],
          ["Days past due", String(opts.daysPastDue)],
        ])}
        <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          Please pay through your renter portal${opts.stage >= 2 ? " immediately" : ""}. Renter access is free and separate from the owner workspace. If you do not have login details, ask your salon to resend your portal invite.
        </p>
        ${emailButton("Pay now", appLink(`/portal/payments/history?invoice=${encodeURIComponent(opts.invoiceId)}`))}
      `,
    }),
  });
}

/** I1 — Security deposit collected, returned, or deducted: notify tenant */
export async function sendSecurityDepositEmail(opts: {
  to: string;
  tenantName: string;
  salonName: string;
  action: "collected" | "returned" | "deducted";
  amount: number;
  newBalance: number;
  note?: string | null;
  ownerId?: string | null;
}) {
  const actionLabel =
    opts.action === "collected" ? "collected" : opts.action === "deducted" ? "deducted" : "returned";
  const subject =
    opts.action === "collected"
      ? `Security deposit collected — $${opts.amount.toFixed(2)}`
      : opts.action === "deducted"
      ? `Security deposit deduction — $${opts.amount.toFixed(2)}`
      : `Security deposit returned — $${opts.amount.toFixed(2)}`;
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject,
    type: "security_deposit_update",
    html: emailBase({
      title:
        opts.action === "collected"
          ? "Security deposit collected."
          : opts.action === "deducted"
          ? "Security deposit deduction recorded."
          : "Security deposit returned.",
      preview: `$${opts.amount.toFixed(2)} ${actionLabel} for ${opts.salonName}.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${opts.tenantName}, a security deposit transaction has been recorded for your account at <strong>${opts.salonName}</strong>.
        </p>
        ${emailMeta([
          ["Transaction", `$${opts.amount.toFixed(2)} ${actionLabel}`],
          ["Remaining balance", `$${opts.newBalance.toFixed(2)}`],
          ...(opts.note ? [["Note", opts.note] as [string, string]] : []),
          ["Salon", opts.salonName],
        ])}
        <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          Questions? Contact your salon directly.
        </p>
        ${emailButton("View your portal", appLink("/portal"))}
      `,
    }),
  });
}

/** I4 — Lease expired with no renewal decision: notify owner */
export async function sendLeaseExpiredOwnerAlertEmail(opts: {
  to: string;
  ownerName: string;
  salonName: string;
  tenantName: string;
  tenantId: string;
  leaseEndsAt: string;
  ownerId?: string | null;
}) {
  const first = opts.ownerName.trim().split(/\s+/)[0] || "there";
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `Lease expired — ${opts.tenantName} has not decided on renewal`,
    type: "lease_expired_owner_alert",
    html: emailBase({
      title: "Renter lease expired — action needed.",
      preview: `${opts.tenantName}'s lease at ${opts.salonName} expired with no renewal decision.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${first}, <strong>${opts.tenantName}</strong>'s lease at <strong>${opts.salonName}</strong> expired on ${opts.leaseEndsAt} and they have not submitted a renewal decision.
        </p>
        <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          Follow up with them directly or update their lease status in your renter workspace.
        </p>
        ${emailButton("Open renter profile", appLink(`/tenants?profile=${encodeURIComponent(opts.tenantId)}`))}
      `,
    }),
  });
}

export type OwnerWorkspaceClosureEmailVariant =
  | "instructions"
  | "closed"
  | "closed_inactive"
  | "closed_final";

/** Build HTML for workspace closure emails (send or admin/owner preview). */
export function buildOwnerWorkspaceClosureEmail(opts: {
  variant: OwnerWorkspaceClosureEmailVariant;
  ownerName: string;
  salonName: string;
  usesGoogleSignIn?: boolean;
  reactivationDays?: number;
  purgeDays?: number;
}): { type: string; subject: string; html: string; previewText: string } {
  const first = opts.ownerName.trim().split(/\s+/)[0] || "there";
  const salon = opts.salonName.trim() || "your workspace";
  const reactivateDays = opts.reactivationDays ?? 7;
  const purgeDays = opts.purgeDays ?? 7;
  const snapshotDays = SNAPSHOT_RETENTION_DAYS;

  if (opts.variant === "instructions") {
    const closeUrl = appLink("/settings?tab=account#close-workspace");
    const confirmCopy = opts.usesGoogleSignIn
      ? "Confirm with the same Google account you use for NXRENT."
      : "Confirm with your password or Google account.";
    const previewText = `Finish scheduling removal of ${salon} from NXRENT.`;
    return {
      type: "owner_workspace_closure_instructions",
      subject: `Close your NXRENT workspace — ${salon}`,
      previewText,
      html: emailBase({
        title: `Hi ${escapeEmailHtml(first)} — close your salon workspace`,
        preview: previewText,
        body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          We received your request to remove your NXRENT owner account and salon data for <strong>${escapeEmailHtml(salon)}</strong>.
          You can complete this yourself in a few minutes — we take a backup snapshot first.
        </p>
        <p style="margin:16px 0;font-size:14px;color:#374151;line-height:1.7;">
          <strong>What happens next</strong>
        </p>
        <ul style="margin:0 0 16px;padding-left:20px;font-size:14px;color:#374151;line-height:1.7;">
          <li>Sign in and open <strong>Settings → Account → Close salon workspace</strong>.</li>
          <li>Turn on the closure option and tap <strong>Close workspace and sign out</strong>.</li>
          <li>${escapeEmailHtml(confirmCopy)}</li>
          <li>Charges for the <strong>current billing month still apply</strong> (no mid-month refund). Renewals stop at the end of that paid period.</li>
          <li><strong>Founding 50% off is lost forever</strong> for this email once you close — even if you sign up again later.</li>
          <li>For <strong>${reactivateDays} days</strong> you may sign in and tap <strong>Reactivate workspace</strong> on the login page. After that, live data is deleted. NXRENT may keep an admin recovery snapshot up to ${snapshotDays} days.</li>
        </ul>
        ${emailButton("Close workspace in settings", closeUrl)}
        <p style="margin:16px 0;font-size:13px;color:#9ca3af;line-height:1.7;">
          Only the primary account holder can close the workspace. If you need help, reply to this email or contact NXRENT support.
        </p>
      `,
      }),
    };
  }

  if (opts.variant === "closed_final") {
    const previewText = `${salon} reactivation window ended. Founding 50% off is permanently lost for this email.`;
    return {
      type: "owner_workspace_closed_final",
      subject: `Workspace permanently closed — founding 50% lost — ${salon}`,
      previewText,
      html: emailBase({
        title: `Hi ${escapeEmailHtml(first)} — closure is final`,
        preview: previewText,
        body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          The <strong>${reactivateDays}-day</strong> reactivation window for <strong>${escapeEmailHtml(salon)}</strong> has ended.
          Your NXRENT workspace is now permanently closed and live salon data is being removed.
        </p>
        <p style="margin:16px 0;font-size:14px;color:#374151;line-height:1.7;">
          <strong>Founding 50% off — permanently lost</strong>
        </p>
        <p style="margin:0 0 16px;font-size:14px;color:#374151;line-height:1.7;">
          Closing ended eligibility for the <strong>founding 50% off</strong> rate on this email address.
          That discount cannot be claimed again if you create a new NXRENT account later.
        </p>
        <ul style="margin:0 0 16px;padding-left:20px;font-size:14px;color:#374151;line-height:1.7;">
          <li>Self-serve <strong>Reactivate workspace</strong> is no longer available.</li>
          <li>Live workspace data is deleted as of this notice.</li>
          <li>NXRENT may keep an admin recovery snapshot for up to <strong>${snapshotDays} days</strong> for staff restore only.</li>
        </ul>
        <p style="margin:16px 0;font-size:13px;color:#9ca3af;line-height:1.7;">
          Questions? Reply to this email or contact NXRENT support.
        </p>
      `,
      }),
    };
  }

  const inactive = opts.variant === "closed_inactive";
  const loginUrl = appLink("/login");
  const feedback = buildOwnerWorkspaceClosureFeedback({
    workspaceName: salon,
    supportEmail: ADMIN_SUPPORT_INBOX_EMAIL,
    inactive,
  });
  const reasonLine = inactive
    ? `Your NXRENT workspace for <strong>${escapeEmailHtml(salon)}</strong> was closed due to inactivity.`
    : `Your NXRENT workspace for <strong>${escapeEmailHtml(salon)}</strong> has been closed.`;
  const previewText = `${salon} is closed. Founding 50% off is no longer available for this email.`;

  return {
    type: "owner_workspace_closed",
    subject: inactive
      ? `Workspace closed due to inactivity — ${salon}`
      : `Your NXRENT workspace is closed — ${salon}`,
    previewText,
    html: emailBase({
      title: `Hi ${escapeEmailHtml(first)} — workspace closed`,
      preview: previewText,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          ${reasonLine}
          Portals for you, your team, and renters are turned off.
        </p>
        <p style="margin:16px 0;font-size:14px;color:#374151;line-height:1.7;">
          <strong>Important — founding offer</strong>
        </p>
        <p style="margin:0 0 16px;font-size:14px;color:#374151;line-height:1.7;">
          Closing ends your eligibility for the <strong>founding 50% off</strong> rate on this email.
          That discount cannot be claimed again if you create a new NXRENT account later.
        </p>
        <ul style="margin:0 0 16px;padding-left:20px;font-size:14px;color:#374151;line-height:1.7;">
          <li>Your <strong>last plan charge for the current billing period will still process</strong> (no mid-month refund). Renewals stop after that paid period ends.</li>
          <li>For <strong>${reactivateDays} days</strong> you may sign in and tap <strong>Reactivate workspace</strong> on the login page.</li>
          <li>After <strong>${purgeDays} days</strong>, live data is permanently deleted (self-serve reopen ends then).</li>
          <li>NXRENT may keep an admin recovery snapshot for up to <strong>${snapshotDays} days</strong> for staff restore.</li>
        </ul>
        ${emailButton("Go to login", loginUrl)}
        <div style="margin:24px 0 0;padding:18px;border:1px solid #e2e8f0;border-radius:14px;background:#f8fafc;">
          <p style="margin:0 0 6px;font-size:15px;font-weight:800;color:#0f172a;">
            ${feedback.prompt}
          </p>
          <p style="margin:0 0 12px;font-size:14px;color:#475569;line-height:1.7;">
            A short reply helps us improve NXRENT for other workspace owners. Tell us what was difficult, what was missing, or what we could have done better.
          </p>
          <a href="${feedback.href}" style="font-size:14px;font-weight:800;color:#047857;text-decoration:underline;">
            Share private feedback
          </a>
        </div>
        <p style="margin:16px 0;font-size:13px;color:#9ca3af;line-height:1.7;">
          You can also reply directly to this email. Feedback is reviewed by the NXRENT support team.
        </p>
      `,
    }),
  };
}

/** Owner-initiated workspace closure — self-serve link from admin standing tools. */
export async function sendOwnerWorkspaceClosureInstructionsEmail(opts: {
  to: string;
  ownerName: string;
  salonName: string;
  usesGoogleSignIn: boolean;
  ownerId?: string | null;
  reactivationDays?: number;
  purgeDays?: number;
}) {
  const built = buildOwnerWorkspaceClosureEmail({
    variant: "instructions",
    ownerName: opts.ownerName,
    salonName: opts.salonName,
    usesGoogleSignIn: opts.usesGoogleSignIn,
    reactivationDays: opts.reactivationDays,
    purgeDays: opts.purgeDays,
  });
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: built.subject,
    type: built.type,
    html: built.html,
  });
}

/** Sent after a workspace is actually closed (admin or owner). */
export async function sendOwnerWorkspaceClosedEmail(opts: {
  to: string;
  ownerName: string;
  salonName: string;
  ownerId?: string | null;
  reactivationDays?: number;
  purgeDays?: number;
  reason?: string | null;
}) {
  const built = buildOwnerWorkspaceClosureEmail({
    variant: opts.reason === "INACTIVE_CLEANUP" ? "closed_inactive" : "closed",
    ownerName: opts.ownerName,
    salonName: opts.salonName,
    reactivationDays: opts.reactivationDays,
    purgeDays: opts.purgeDays,
  });
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    replyTo: ADMIN_SUPPORT_INBOX_EMAIL,
    subject: built.subject,
    type: built.type,
    html: built.html,
  });
}

/** Sent when the 7-day reactivation window ends — right before live data purge. */
export async function sendOwnerWorkspaceClosedFinalEmail(opts: {
  to: string;
  ownerName: string;
  salonName: string;
  ownerId?: string | null;
  reactivationDays?: number;
  purgeDays?: number;
}) {
  const built = buildOwnerWorkspaceClosureEmail({
    variant: "closed_final",
    ownerName: opts.ownerName,
    salonName: opts.salonName,
    reactivationDays: opts.reactivationDays,
    purgeDays: opts.purgeDays,
  });
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: built.subject,
    type: built.type,
    html: built.html,
  });
}

/** J1b — Owner put on payment hold by admin (PAYMENT_REQUIRED) */
export async function sendOwnerPaymentHoldEmail(opts: {
  to: string;
  ownerName: string;
  salonName: string;
  note?: string | null;
  ownerId?: string | null;
}) {
  const first = opts.ownerName.trim().split(/\s+/)[0] || "there";
  const salon = opts.salonName.trim() || "your workspace";
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `Action required: NXRENT plan payment hold — ${salon}`,
    type: "owner_payment_hold",
    html: emailBase({
      title: `Hi ${escapeEmailHtml(first)} — payment hold`,
      preview: `${salon} has a payment hold. Pay the NXRENT plan to restore full access.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Your workspace <strong>${escapeEmailHtml(salon)}</strong> is on a <strong>payment hold</strong> because the NXRENT plan is not current. Editing is paused, and renters cannot pay from their portal until you pay.
        </p>
        ${opts.note ? `<p style="margin:16px 0;font-size:14px;color:#374151;line-height:1.7;"><strong>Details:</strong> ${escapeEmailHtml(opts.note)}</p>` : ""}
        <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          Sign in and choose <strong>Pay NXRENT plan</strong>. You'll enter the card on Stripe's page.
        </p>
        ${emailOwnerBillingAccessCta({ to: opts.to, buttonLabel: "Pay NXRENT plan" })}
        <p style="margin:16px 0;font-size:13px;color:#9ca3af;line-height:1.7;">
          If this looks wrong, reply to this email or open a support ticket in NXRENT.
        </p>
      `,
    }),
  });
}

/** J1c — Owner workspace restored to active by admin */
export async function sendOwnerWorkspaceRestoredEmail(opts: {
  to: string;
  ownerName: string;
  salonName: string;
  previousStanding: "PAYMENT_REQUIRED" | "SUSPENDED";
  ownerId?: string | null;
}) {
  const first = opts.ownerName.trim().split(/\s+/)[0] || "there";
  const salon = opts.salonName.trim() || "your workspace";
  const wasHold = opts.previousStanding === "PAYMENT_REQUIRED";
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `Workspace restored — ${salon}`,
    type: "owner_workspace_restored",
    html: emailBase({
      title: `Hi ${escapeEmailHtml(first)} — workspace restored`,
      preview: `${salon} has been restored to full access.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Good news — your workspace <strong>${escapeEmailHtml(salon)}</strong> is active again. ${wasHold ? "The payment hold is lifted." : "The suspension is cleared."} You and your renters have full access.
        </p>
        <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          Renters can open their portals and pay as usual. No extra step on your side.
        </p>
        ${emailOwnerBillingAccessCta({ to: opts.to, buttonLabel: "Go to dashboard", billingHint: false })}
        <p style="margin:16px 0;font-size:13px;color:#9ca3af;line-height:1.7;">
          Questions? Contact NxRent support at any time.
        </p>
      `,
    }),
  });
}

/** J2 — Owner manually suspended by admin */
export async function sendOwnerSuspendedByAdminEmail(opts: {
  to: string;
  ownerName: string;
  salonName: string;
  note?: string | null;
  ownerId?: string | null;
}) {
  const first = opts.ownerName.trim().split(/\s+/)[0] || "there";
  const salon = opts.salonName.trim() || "your workspace";
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `Your workspace has been suspended — ${salon}`,
    type: "owner_suspended_by_admin",
    html: emailBase({
      title: `Hi ${first} — workspace suspended`,
      preview: `${salon} has been suspended.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Your workspace <strong>${escapeEmailHtml(salon)}</strong> is suspended. Renters cannot use their portals or pay online until NXRENT restores it.
        </p>
        ${opts.note ? `<p style="margin:16px 0;font-size:14px;color:#374151;line-height:1.7;"><strong>Details:</strong> ${escapeEmailHtml(opts.note)}</p>` : ""}
        <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          Sign in and open a support ticket if you need this reversed.
        </p>
        ${emailOwnerBillingAccessCta({ to: opts.to, buttonLabel: "Sign in to NXRENT", billingHint: false })}
      `,
    }),
  });
}

/** Renter tax-year PDF — attached for booth rental tax records. */
export async function sendRenterTaxStatementEmail(opts: {
  to: string;
  tenantName: string;
  salonName: string;
  year: number;
  ownerId?: string | null;
  context: "move_out" | "tax_year";
  rowCount: number;
  attachment: { filename: string; content: Buffer };
}) {
  const first = opts.tenantName.trim().split(/\s+/)[0] || "there";
  const movedOutIntro =
    opts.context === "move_out"
      ? `<p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${escapeEmailHtml(first)}, your booth rental at <strong>${escapeEmailHtml(opts.salonName)}</strong> has ended. Attached is your final transaction statement.
        </p>`
      : `<p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${escapeEmailHtml(first)}, <strong>${escapeEmailHtml(opts.salonName)}</strong> sent your ${opts.year} transaction statement for tax records.
        </p>`;

  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject:
      opts.context === "move_out"
        ? `Your final ${opts.year} statement — ${opts.salonName}`
        : `Your ${opts.year} payment history — ${opts.salonName}`,
    type: "renter_tax_statement",
    attachments: [
      {
        filename: opts.attachment.filename,
        content: opts.attachment.content,
        contentType: "application/pdf",
      },
    ],
    html: emailBase({
      title: opts.context === "move_out" ? "Your final transaction statement" : "Your transaction statement",
      preview: `${opts.salonName} sent your ${opts.year} transaction statement (PDF).`,
      body: `
        ${movedOutIntro}
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          The PDF includes your <strong>${opts.year}</strong> invoices, payments, and account credits (${opts.rowCount} line${opts.rowCount === 1 ? "" : "s"}). Keep it with your business expense records.
        </p>
        ${emailMeta([
          ["Salon", opts.salonName],
          ["Tax year", String(opts.year)],
          ["Attachment", opts.attachment.filename],
        ])}
        <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
          Questions about a line item? Reply to your salon or use Messages in the renter portal.
        </p>
      `,
    }),
  });
}

/** Owner copy when emailing a renter tax-year PDF. */
export async function sendOwnerRenterTaxStatementCopyEmail(opts: {
  to: string;
  tenantId: string;
  tenantName: string;
  salonName: string;
  year: number;
  ownerId?: string | null;
  rowCount: number;
  attachment: { filename: string; content: Buffer };
}) {
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `${opts.tenantName} — ${opts.year} statement PDF (your copy)`,
    type: "owner_renter_tax_statement_copy",
    attachments: [
      {
        filename: opts.attachment.filename,
        content: opts.attachment.content,
        contentType: "application/pdf",
      },
    ],
    html: emailBase({
      title: "Renter statement copy",
      preview: `Copy of ${opts.tenantName}'s ${opts.year} transaction statement for your records.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Attached is the same <strong>${opts.year}</strong> statement PDF sent to <strong>${escapeEmailHtml(opts.tenantName)}</strong> (${opts.rowCount} line${opts.rowCount === 1 ? "" : "s"}).
        </p>
        ${emailMeta([
          ["Renter", opts.tenantName],
          ["Tax year", String(opts.year)],
          ["Salon", opts.salonName],
        ])}
        ${emailButton("Open renter profile", appLink(`/tenants?profile=${encodeURIComponent(opts.tenantId)}`))}
      `,
    }),
  });
}

export type VaultExpiryKind = "insurance" | "license" | "ce";

const VAULT_EXPIRY_COPY: Record<
  VaultExpiryKind,
  {
    typePrefix: string;
    tenantExpiredSubject: string;
    tenantExpiringSubject: (days: number) => string;
    tenantTitleExpired: string;
    tenantTitleSoon: string;
    tenantNoun: string;
    tenantUploadHint: string;
    ownerExpiredSubject: (name: string) => string;
    ownerExpiringSubject: (name: string, days: number) => string;
    ownerTitleExpired: string;
    ownerTitleSoon: string;
    ownerFollowUp: string;
  }
> = {
  insurance: {
    typePrefix: "coi",
    tenantExpiredSubject: "Insurance expired — upload updated COI",
    tenantExpiringSubject: (days) => `Insurance expires in ${days} days`,
    tenantTitleExpired: "Insurance certificate expired",
    tenantTitleSoon: "Insurance expiring soon",
    tenantNoun: "liability insurance document",
    tenantUploadHint: "Upload an updated certificate of insurance (COI) in your renter portal so your coverage stays current.",
    ownerExpiredSubject: (name) => `${name} — insurance expired`,
    ownerExpiringSubject: (name, days) => `${name} — insurance expires in ${days} days`,
    ownerTitleExpired: "Renter insurance expired",
    ownerTitleSoon: "Renter insurance expiring",
    ownerFollowUp: "Review their document vault and request an updated COI if needed.",
  },
  license: {
    typePrefix: "license",
    tenantExpiredSubject: "Professional license expired — upload an updated license",
    tenantExpiringSubject: (days) => `Professional license expires in ${days} days`,
    tenantTitleExpired: "Professional license expired",
    tenantTitleSoon: "Professional license expiring soon",
    tenantNoun: "professional license",
    tenantUploadHint: "Upload an updated state board license in your renter portal with the new expiration date.",
    ownerExpiredSubject: (name) => `${name} — professional license expired`,
    ownerExpiringSubject: (name, days) => `${name} — professional license expires in ${days} days`,
    ownerTitleExpired: "Renter license expired",
    ownerTitleSoon: "Renter license expiring",
    ownerFollowUp: "Review their document vault and request an updated professional license if needed.",
  },
  ce: {
    typePrefix: "ce",
    tenantExpiredSubject: "Continuing education expired — upload updated CE hours",
    tenantExpiringSubject: (days) => `CE hours expire in ${days} days`,
    tenantTitleExpired: "Continuing education expired",
    tenantTitleSoon: "Continuing education expiring soon",
    tenantNoun: "continuing education document",
    tenantUploadHint: "Upload proof of current CE hours in your renter portal with the new expiration or completion date.",
    ownerExpiredSubject: (name) => `${name} — CE hours expired`,
    ownerExpiringSubject: (name, days) => `${name} — CE hours expire in ${days} days`,
    ownerTitleExpired: "Renter CE expired",
    ownerTitleSoon: "Renter CE expiring",
    ownerFollowUp: "Review their document vault and request updated continuing education if needed.",
  },
};

export async function sendVaultDocExpiryTenantReminderEmail(opts: {
  kind: VaultExpiryKind;
  to: string;
  tenantName: string;
  salonName: string;
  docLabel: string;
  expiresAt: Date;
  expired: boolean;
  daysRemaining?: number;
  ownerId: string;
  docId: string;
}) {
  const copy = VAULT_EXPIRY_COPY[opts.kind];
  const endStr = opts.expiresAt.toLocaleDateString();
  const type = opts.expired ? `${copy.typePrefix}_expired` : `${copy.typePrefix}_expiry_${opts.daysRemaining ?? 30}d`;
  const subject = opts.expired ? copy.tenantExpiredSubject : copy.tenantExpiringSubject(opts.daysRemaining ?? 30);
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `${subject} [doc:${opts.docId}]`,
    type,
    html: emailBase({
      title: opts.expired ? copy.tenantTitleExpired : copy.tenantTitleSoon,
      preview: `${opts.docLabel} — ${endStr}`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${escapeEmailText(opts.tenantName)}, your ${copy.tenantNoun} <strong>${escapeEmailText(opts.docLabel)}</strong> at <strong>${escapeEmailText(opts.salonName)}</strong>
          ${opts.expired ? "has expired" : `expires on <strong>${escapeEmailText(endStr)}</strong>`}.
        </p>
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          ${copy.tenantUploadHint}
        </p>
        ${emailButton("Open documents", appLink("/portal/documents"))}
      `,
    }),
  });
}

export async function sendVaultDocExpiryOwnerAlertEmail(opts: {
  kind: VaultExpiryKind;
  to: string;
  tenantName: string;
  docLabel: string;
  expiresAt: Date;
  expired: boolean;
  daysRemaining?: number;
  ownerId: string;
  docId: string;
}) {
  const copy = VAULT_EXPIRY_COPY[opts.kind];
  const endStr = opts.expiresAt.toLocaleDateString();
  const type = opts.expired ? `${copy.typePrefix}_expired` : `${copy.typePrefix}_expiry_${opts.daysRemaining ?? 30}d`;
  const subject = opts.expired
    ? copy.ownerExpiredSubject(opts.tenantName)
    : copy.ownerExpiringSubject(opts.tenantName, opts.daysRemaining ?? 30);
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `${subject} [doc:${opts.docId}]`,
    type,
    html: emailBase({
      title: opts.expired ? copy.ownerTitleExpired : copy.ownerTitleSoon,
      preview: `${opts.docLabel} — ${endStr}`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          <strong>${escapeEmailText(opts.tenantName)}</strong>'s ${copy.tenantNoun} <strong>${escapeEmailText(opts.docLabel)}</strong>
          ${opts.expired ? "expired" : `expires on <strong>${escapeEmailText(endStr)}</strong>`}.
        </p>
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          ${copy.ownerFollowUp}
        </p>
        ${emailButton("Open renters", appLink("/tenants"))}
      `,
    }),
  });
}

export async function sendDocumentUploadRequestEmail(opts: {
  to: string;
  tenantName: string;
  salonName: string;
  requestTitle: string;
  note?: string | null;
  dueAt?: Date | null;
  ownerId: string;
  requestId: string;
}) {
  const due = opts.dueAt ? opts.dueAt.toLocaleDateString() : null;
  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `${opts.salonName} requested a document`,
    type: "document_upload_request",
    html: emailBase({
      title: "Document requested",
      preview: opts.requestTitle,
      body: `
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Hi ${escapeEmailText(opts.tenantName)}, <strong>${escapeEmailText(opts.salonName)}</strong> requested <strong>${escapeEmailText(opts.requestTitle)}</strong>${due ? ` by <strong>${escapeEmailText(due)}</strong>` : ""}.
        </p>
        ${opts.note ? `<p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">${escapeEmailText(opts.note)}</p>` : ""}
        <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
          Open Documents in your renter portal. The request closes automatically when you upload the matching file.
        </p>
        ${emailButton("Upload document", appLink(`/portal/documents?request=${encodeURIComponent(opts.requestId)}`))}
      `,
    }),
  });
}

/** Admin broadcast to active portal users (owners + renters). */
export async function sendPlatformAnnouncementEmail(opts: {
  to: string;
  firstName: string;
  subject: string;
  bodyText: string;
  ctaLabel?: string;
  ctaHref?: string;
  ownerId?: string | null;
}) {
  const first = opts.firstName.trim() || "there";
  const safeFirst = escapeEmailHtml(first);
  const chunks = opts.bodyText
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const blocks =
    chunks.length > 0
      ? chunks
          .map(
            (p) =>
              `<p style="margin:0 0 14px;font-size:15px;color:#374151;line-height:1.7;">${escapeEmailHtml(p).replace(/\n/g, "<br/>")}</p>`,
          )
          .join("")
      : `<p style="margin:0 0 14px;font-size:15px;color:#374151;line-height:1.7;">${escapeEmailHtml(opts.bodyText.trim())}</p>`;
  const ctaLabel = opts.ctaLabel?.trim() ?? "";
  const ctaHref = opts.ctaHref?.trim() ?? "";
  const ctaBlock =
    ctaLabel && ctaHref
      ? emailButton(escapeEmailHtml(ctaLabel), ctaHref)
      : ctaLabel
        ? emailButton(escapeEmailHtml(ctaLabel), appLink("/login"))
        : "";

  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: opts.subject.trim() || "A note from NXrent",
    type: "platform_announcement",
    html: emailBase({
      title: `Hi ${safeFirst}`,
      preview: opts.subject.trim() || "A note from NXrent",
      body: `
        ${blocks}
        ${ctaBlock}
        <p style="margin:20px 0 0;font-size:13px;color:#9ca3af;line-height:1.6;">
          You received this because your NXrent portal account is active.
        </p>
      `,
    }),
  });
}

/** Invite (or remind) a recipient to review and electronically sign an agreement envelope. */
export async function sendAgreementSignInviteEmail(opts: {
  to: string;
  recipientName: string;
  salonName: string;
  documentTitle: string;
  signUrl: string;
  expiresAt: Date;
  ownerId?: string | null;
  role?: string | null;
  reminder?: boolean;
}) {
  const first = opts.recipientName.trim().split(/\s+/)[0] || "there";
  const salon = opts.salonName.trim() || "your salon";
  const title = opts.documentTitle.trim() || "Agreement";
  const expiresLabel = opts.expiresAt.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const roleHint =
    opts.role === "OWNER"
      ? "You are asked to countersign as the salon owner."
      : "Please review the document carefully before signing.";
  const isReminder = opts.reminder === true;

  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: isReminder
      ? `${salon}: reminder — signature still needed for ${title}`
      : `${salon}: signature requested — ${title}`,
    type: isReminder ? "agreement_sign_reminder" : "agreement_sign_invite",
    html: emailBase({
      title: isReminder ? "Signature reminder" : "Signature requested",
      preview: isReminder
        ? `${salon} is waiting for your signature on “${title}”.`
        : `${salon} sent “${title}” for your electronic signature.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">Hi ${escapeEmailHtml(first)},</p>
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">
          ${
            isReminder
              ? `<strong>${escapeEmailHtml(salon)}</strong> is still waiting for your electronic signature on <strong>${escapeEmailHtml(title)}</strong>.`
              : `<strong>${escapeEmailHtml(salon)}</strong> sent <strong>${escapeEmailHtml(title)}</strong> for your electronic signature.`
          }
        </p>
        <p style="margin:0 0 8px;font-size:14px;line-height:1.65;color:#64748b;">${escapeEmailHtml(roleHint)}</p>
        ${emailMeta([
          ["Document", escapeEmailHtml(title)],
          ["Salon", escapeEmailHtml(salon)],
          ["Link expires", escapeEmailHtml(expiresLabel)],
        ])}
        ${emailButton(isReminder ? "Review &amp; sign now" : "Review &amp; sign", opts.signUrl)}
        <p style="margin:18px 0 0;font-size:13px;line-height:1.65;color:#94a3b8;">
          This secure link is unique to you. Do not forward it. If you were not expecting this request, contact the salon.
        </p>
      `,
    }),
  });
}

/** Another party signed; envelope still waiting on remaining signatures. */
export async function sendAgreementPartySignedEmail(opts: {
  to: string;
  recipientName: string;
  salonName: string;
  documentTitle: string;
  actorLabel: string;
  ownerId?: string | null;
  openUrl?: string | null;
}) {
  const first = opts.recipientName.trim().split(/\s+/)[0] || "there";
  const salon = opts.salonName.trim() || "your salon";
  const title = opts.documentTitle.trim() || "Agreement";
  const actor = opts.actorLabel.trim() || "A party";

  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `${salon}: ${actor} signed “${title}”`,
    type: "agreement_party_signed",
    html: emailBase({
      title: "Signature progress",
      preview: `${actor} signed “${title}”. Remaining parties still need to sign.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">Hi ${escapeEmailHtml(first)},</p>
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">
          <strong>${escapeEmailHtml(actor)}</strong> signed <strong>${escapeEmailHtml(title)}</strong> for <strong>${escapeEmailHtml(salon)}</strong>.
          The envelope is still waiting on remaining signatures.
        </p>
        ${emailMeta([
          ["Document", escapeEmailHtml(title)],
          ["Salon", escapeEmailHtml(salon)],
          ["Latest signer", escapeEmailHtml(actor)],
        ])}
        ${opts.openUrl ? emailButton("Open agreement", opts.openUrl) : ""}
      `,
    }),
  });
}

/** All required parties signed; final PDFs are ready. */
export async function sendAgreementCompletedEmail(opts: {
  to: string;
  recipientName: string;
  salonName: string;
  documentTitle: string;
  ownerId?: string | null;
  openUrl?: string | null;
}) {
  const first = opts.recipientName.trim().split(/\s+/)[0] || "there";
  const salon = opts.salonName.trim() || "your salon";
  const title = opts.documentTitle.trim() || "Agreement";

  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `${salon}: “${title}” is fully signed`,
    type: "agreement_completed",
    html: emailBase({
      title: "Agreement completed",
      preview: `Everyone has signed “${title}”. Your signed copy is ready.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">Hi ${escapeEmailHtml(first)},</p>
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">
          <strong>${escapeEmailHtml(title)}</strong> for <strong>${escapeEmailHtml(salon)}</strong> is fully signed.
          The final PDF and certificate of completion are ready in NXRENT.
        </p>
        ${emailMeta([
          ["Document", escapeEmailHtml(title)],
          ["Salon", escapeEmailHtml(salon)],
          ["Status", "Completed"],
        ])}
        ${opts.openUrl ? emailButton("View signed agreement", opts.openUrl) : ""}
      `,
    }),
  });
}

export async function sendAgreementDeclinedEmail(opts: {
  to: string;
  recipientName: string;
  salonName: string;
  documentTitle: string;
  actorLabel: string;
  reason?: string | null;
  ownerId?: string | null;
  openUrl?: string | null;
}) {
  const first = opts.recipientName.trim().split(/\s+/)[0] || "there";
  const salon = opts.salonName.trim() || "your salon";
  const title = opts.documentTitle.trim() || "Agreement";
  const actor = opts.actorLabel.trim() || "A party";
  const reason = opts.reason?.trim();

  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `${salon}: “${title}” was declined`,
    type: "agreement_declined",
    html: emailBase({
      title: "Agreement declined",
      preview: `${actor} declined to sign “${title}”.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">Hi ${escapeEmailHtml(first)},</p>
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">
          <strong>${escapeEmailHtml(actor)}</strong> declined to sign <strong>${escapeEmailHtml(title)}</strong>
          for <strong>${escapeEmailHtml(salon)}</strong>. Signing is closed for this envelope.
        </p>
        ${
          reason
            ? `<p style="margin:0 0 16px;font-size:14px;line-height:1.65;color:#64748b;">Reason: ${escapeEmailHtml(reason)}</p>`
            : ""
        }
        ${emailMeta([
          ["Document", escapeEmailHtml(title)],
          ["Salon", escapeEmailHtml(salon)],
          ["Status", "Declined"],
        ])}
        ${opts.openUrl ? emailButton("Open agreement", opts.openUrl) : ""}
      `,
    }),
  });
}

export async function sendAgreementCanceledEmail(opts: {
  to: string;
  recipientName: string;
  salonName: string;
  documentTitle: string;
  ownerId?: string | null;
  reason?: string | null;
}) {
  const first = opts.recipientName.trim().split(/\s+/)[0] || "there";
  const salon = opts.salonName.trim() || "your salon";
  const title = opts.documentTitle.trim() || "Agreement";
  const reason = opts.reason?.trim();

  return sendEmail({
    ownerId: opts.ownerId,
    to: opts.to,
    subject: `${salon}: “${title}” was canceled`,
    type: "agreement_canceled",
    html: emailBase({
      title: "Agreement canceled",
      preview: `The signing request for “${title}” was canceled.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">Hi ${escapeEmailHtml(first)},</p>
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#334155;">
          The electronic signature request for <strong>${escapeEmailHtml(title)}</strong>
          from <strong>${escapeEmailHtml(salon)}</strong> was canceled. You no longer need to sign.
        </p>
        ${
          reason
            ? `<p style="margin:0 0 16px;font-size:14px;line-height:1.65;color:#64748b;">Note: ${escapeEmailHtml(reason)}</p>`
            : ""
        }
        ${emailMeta([
          ["Document", escapeEmailHtml(title)],
          ["Salon", escapeEmailHtml(salon)],
          ["Status", "Canceled"],
        ])}
      `,
    }),
  });
}
