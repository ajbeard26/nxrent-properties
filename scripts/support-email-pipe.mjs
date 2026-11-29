#!/usr/bin/env node
/**
 * cPanel / Postfix pipe: forward inbound mail into NXRENT support ticket replies.
 *
 * Example pipe command:
 *   /usr/bin/node /var/www/nxrent/nxrent-app/scripts/support-email-pipe.mjs
 *
 * Requires in .env:
 *   NXRENT_SUPPORT_INBOUND_SECRET=...
 *   NXRENT_APP_URL=https://nxrent.com
 */
import { readFileSync } from "fs";

const ROOT = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const envPath = `${ROOT}/.env`;

function loadEnv() {
  try {
    const raw = readFileSync(envPath, "utf8");
    for (const line of raw.split("\n")) {
      const t = line.trim();
      if (!t || t.startsWith("#")) continue;
      const i = t.indexOf("=");
      if (i < 1) continue;
      const key = t.slice(0, i).trim();
      let val = t.slice(i + 1).trim();
      val = val.replace(/^["']|["']$/g, "");
      if (!process.env[key]) process.env[key] = val;
    }
  } catch {
    /* optional */
  }
}

function parseRawEmail(raw) {
  const sep = raw.search(/\r?\n\r?\n/);
  const head = sep >= 0 ? raw.slice(0, sep) : raw;
  const body = sep >= 0 ? raw.slice(sep).replace(/^\r?\n\r?\n/, "") : "";

  const headers = {};
  for (const line of head.split(/\r?\n/)) {
    if (/^\s/.test(line)) continue;
    const idx = line.indexOf(":");
    if (idx < 1) continue;
    const k = line.slice(0, idx).trim().toLowerCase();
    const v = line.slice(idx + 1).trim();
    headers[k] = headers[k] ? `${headers[k]} ${v}` : v;
  }

  return {
    from: headers.from || "",
    to: headers.to || "",
    subject: headers.subject || "",
    text: body,
    inReplyTo: headers["in-reply-to"] || "",
    references: headers.references || "",
  };
}

async function main() {
  loadEnv();
  const secret = process.env.NXRENT_SUPPORT_INBOUND_SECRET || "";
  const base = (process.env.NXRENT_APP_URL || "https://nxrent.com").replace(/\/$/, "");
  if (!secret) {
    console.error("[support-email-pipe] NXRENT_SUPPORT_INBOUND_SECRET missing");
    process.exit(1);
  }

  const raw = readFileSync(0, "utf8");
  const parsed = parseRawEmail(raw);

  const res = await fetch(`${base}/api/webhooks/support-inbound`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(parsed),
  });

  const text = await res.text();
  if (!res.ok) {
    console.error(`[support-email-pipe] HTTP ${res.status}: ${text}`);
    process.exit(1);
  }
  console.log(`[support-email-pipe] ok: ${text}`);
}

main().catch((e) => {
  console.error("[support-email-pipe]", e);
  process.exit(1);
});
