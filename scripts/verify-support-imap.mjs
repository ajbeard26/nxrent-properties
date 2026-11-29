#!/usr/bin/env node
/**
 * Test Hostinger IMAP login using .env on this server (no Next.js).
 *   node scripts/verify-support-imap.mjs
 */
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { ImapFlow } from "imapflow";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const envPath = join(ROOT, ".env");

function loadEnv() {
  const raw = readFileSync(envPath, "utf8");
  for (const line of raw.split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i < 1) continue;
    const key = t.slice(0, i).trim();
    let val = t.slice(i + 1).trim();
    val = val.replace(/^["']|["']$/g, "");
    process.env[key] = val;
  }
}

function pick(name, fallback = "") {
  return (process.env[name] || fallback).trim();
}

async function tryLogin(loginMethod) {
  const host = pick("NXRENT_SUPPORT_IMAP_HOST", "imap.hostinger.com");
  const port = Number(pick("NXRENT_SUPPORT_IMAP_PORT", "993"));
  const user = pick("NXRENT_SUPPORT_IMAP_USER");
  const pass = pick("NXRENT_SUPPORT_IMAP_PASS");
  const mailbox = pick("NXRENT_SUPPORT_IMAP_MAILBOX", "INBOX");

  if (!user || !pass) {
    console.error("Missing NXRENT_SUPPORT_IMAP_USER or NXRENT_SUPPORT_IMAP_PASS in .env");
    process.exit(1);
  }

  const auth = { user, pass };
  if (loginMethod) auth.loginMethod = loginMethod;

  console.log(`Host: ${host}:${port}`);
  console.log(`User: ${user}`);
  console.log(`Pass length: ${pass.length} chars (no value printed)`);
  if (pass.includes(" ") && !pass.startsWith('"')) {
    console.warn("WARNING: password contains spaces — remove inline notes on the .env line.");
  }
  if (loginMethod) console.log(`Login method: ${loginMethod}`);

  const client = new ImapFlow({
    host,
    port,
    secure: true,
    servername: host,
    auth,
    logger: false,
  });

  try {
    await client.connect();
    const lock = await client.getMailboxLock(mailbox);
    const st = await client.status(mailbox, { unseen: true });
    lock.release();
    await client.logout();
    console.log("OK — IMAP login succeeded.");
    console.log(`Mailbox: ${mailbox}, unseen: ${st?.unseen ?? "?"}`);
    return true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const extra = e?.responseText || e?.serverResponseCode || "";
    console.error(`FAIL — ${msg}${extra ? ` (${extra})` : ""}`);
    return false;
  }
}

async function main() {
  loadEnv();
  console.log(`Reading ${envPath}\n`);

  if (await tryLogin(undefined)) process.exit(0);

  console.log("\nRetry with LOGIN...");
  if (await tryLogin("LOGIN")) process.exit(0);

  console.log("\nRetry with AUTH=PLAIN...");
  if (await tryLogin("AUTH=PLAIN")) process.exit(0);

  console.log("\nAll attempts failed. In hPanel: reset hello@nxrent.com password,");
  console.log("log in at Hostinger webmail with that password, then update .env (one line, no comments).");
  process.exit(1);
}

main();
