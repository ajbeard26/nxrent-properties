import { existsSync, readFileSync } from "fs";
import path from "path";

const IMAP_KEYS = [
  "NXRENT_SUPPORT_IMAP_ENABLED",
  "NXRENT_SUPPORT_IMAP_HOST",
  "NXRENT_SUPPORT_IMAP_PORT",
  "NXRENT_SUPPORT_IMAP_USER",
  "NXRENT_SUPPORT_IMAP_PASS",
  "NXRENT_SUPPORT_IMAP_MAILBOX",
  "NXRENT_SUPPORT_IMAP_MAX_PER_RUN",
  "NXRENT_SUPPORT_IMAP_LOGIN_METHOD",
  "NXRENT_SUPPORT_IMAP_SECURE",
  "NXRENT_SUPPORT_IMAP_DEBUG",
] as const;

function parseDotEnv(content: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of content.split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i < 1) continue;
    const key = t.slice(0, i).trim();
    let val = t.slice(i + 1).trim();
    val = val.replace(/^["']|["']$/g, "");
    out[key] = val;
  }
  return out;
}

/** Latest IMAP-related vars from project .env files (same order as verify-support-imap.mjs). */
function loadSupportImapEnvFromDisk(root = process.cwd()): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const file of [".env", ".env.local", ".env.production"]) {
    const p = path.join(root, file);
    if (!existsSync(p)) continue;
    try {
      Object.assign(merged, parseDotEnv(readFileSync(p, "utf8")));
    } catch {
      /* skip unreadable */
    }
  }
  return merged;
}

function pick(disk: Record<string, string>, name: (typeof IMAP_KEYS)[number]): string {
  const fromFile = disk[name]?.trim();
  if (fromFile) return fromFile;
  return (process.env[name] || "").trim();
}

/** Prefer on-disk .env for IMAP (PM2 often keeps stale env until restart). */
export function resolveSupportImapEnv(): Record<string, string> {
  const disk = loadSupportImapEnvFromDisk();
  const out: Record<string, string> = {};
  for (const key of IMAP_KEYS) {
    out[key] = pick(disk, key);
  }
  return out;
}
