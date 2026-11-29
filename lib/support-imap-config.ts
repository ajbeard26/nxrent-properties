/** Hostinger / generic IMAP inbox for support reply piping (see lib/cron/poll-support-inbound-imap.ts). */

import { resolveSupportImapEnv } from "@/lib/support-imap-env-file";

export type SupportImapConfig = {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  mailbox: string;
  maxPerRun: number;
  /** Optional: LOGIN, AUTH=LOGIN, AUTH=PLAIN (some hosts e.g. Hostinger). */
  loginMethod?: string;
};

function envBool(raw: string | undefined, defaultValue: boolean): boolean {
  if (raw == null || raw.trim() === "") return defaultValue;
  const v = raw.trim().toLowerCase();
  if (v === "1" || v === "true" || v === "yes" || v === "on") return true;
  if (v === "0" || v === "false" || v === "no" || v === "off") return false;
  return defaultValue;
}

export function getSupportImapConfig(): SupportImapConfig | null {
  const env = resolveSupportImapEnv();

  const user = env.NXRENT_SUPPORT_IMAP_USER;
  const pass = env.NXRENT_SUPPORT_IMAP_PASS;
  if (!user || !pass) return null;
  if (!user.includes("@")) return null;

  const enabled = envBool(env.NXRENT_SUPPORT_IMAP_ENABLED, true);
  if (!enabled) return null;

  const portRaw = Number(env.NXRENT_SUPPORT_IMAP_PORT || "993");
  const port = Number.isFinite(portRaw) && portRaw > 0 ? portRaw : 993;
  const maxRaw = Number(env.NXRENT_SUPPORT_IMAP_MAX_PER_RUN || "25");
  const maxPerRun = Number.isFinite(maxRaw) && maxRaw > 0 ? Math.min(maxRaw, 100) : 25;

  const loginMethod = env.NXRENT_SUPPORT_IMAP_LOGIN_METHOD;

  return {
    enabled: true,
    host: env.NXRENT_SUPPORT_IMAP_HOST || "imap.hostinger.com",
    port,
    secure: envBool(env.NXRENT_SUPPORT_IMAP_SECURE, port === 993),
    user,
    pass,
    mailbox: env.NXRENT_SUPPORT_IMAP_MAILBOX || "INBOX",
    maxPerRun,
    loginMethod: loginMethod || undefined,
  };
}
