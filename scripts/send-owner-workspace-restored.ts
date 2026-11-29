/**
 * Send the "workspace restored" email after a manual billing repair.
 * Self-contained (no @next/env / server-only) so it runs under local tsx on VPS.
 *
 * Usage:
 *   ./node_modules/.bin/tsx scripts/send-owner-workspace-restored.ts --email=luxstudioempire@gmail.com
 *   ./node_modules/.bin/tsx scripts/send-owner-workspace-restored.ts --owner=cmv...
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import nodemailer from "nodemailer";
import { PrismaClient } from "../generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

function loadDotEnv() {
  const envPath = resolve(process.cwd(), ".env");
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

loadDotEnv();

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is not set");
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
  log: ["error"],
});

function argValue(name: string): string | null {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(`--${name}=`.length).trim() || null : null;
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function main() {
  const email = argValue("email")?.toLowerCase() ?? null;
  const ownerId = argValue("owner");
  if (!email && !ownerId) {
    console.error("Pass --email=... or --owner=...");
    process.exit(1);
  }

  const owner = await prisma.salonOwner.findFirst({
    where: ownerId
      ? { id: ownerId }
      : { email: { equals: email!, mode: "insensitive" } },
    select: {
      id: true,
      name: true,
      salonName: true,
      email: true,
      workspaceStanding: true,
      user: { select: { email: true } },
    },
  });
  if (!owner) {
    console.error("Owner not found");
    process.exit(1);
  }

  const to = owner.user?.email?.trim() || owner.email?.trim();
  if (!to) {
    console.error("No email on owner");
    process.exit(1);
  }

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
  if (map.smtp_enabled !== "true") {
    console.error("SMTP is not enabled in Admin → Email");
    process.exit(1);
  }

  const host = map.smtp_host?.trim();
  const user = map.smtp_user?.trim();
  const pass = map.smtp_pass ?? "";
  const fromEmail = map.smtp_from_email?.trim() || "hello@nxrent.com";
  const fromName = map.smtp_from_name?.trim() || "NXRENT";
  const port = map.smtp_port ? parseInt(map.smtp_port, 10) : 465;
  const mode = (map.smtp_security_mode ?? "").trim().toUpperCase();
  // Match lib/email.ts buildTransporter: 465 => SSL, STARTTLS => requireTLS.
  const secure =
    mode === "SSL_TLS" ? true : mode === "STARTTLS" ? false : port === 465 || map.smtp_secure === "true";
  const requireTLS = mode === "STARTTLS";

  if (!host || !user) {
    console.error("SMTP host/user missing");
    process.exit(1);
  }

  const salon = owner.salonName?.trim() || owner.name?.trim() || "your workspace";
  const first = (owner.name?.trim().split(/\s+/)[0] || "there").replace(/[<>]/g, "");
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://nxrent.com").replace(/\/$/, "");

  const subject = `Workspace restored — ${salon}`;
  const html = `
    <div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#111827;">
      <h1 style="font-size:20px;margin:0 0 16px;">Hi ${escapeHtml(first)} — workspace restored</h1>
      <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.7;">
        Good news — your workspace <strong>${escapeHtml(salon)}</strong> is active again.
        The payment hold is lifted. You and your renters have full access.
      </p>
      <p style="margin:16px 0;font-size:14px;color:#6b7280;line-height:1.7;">
        Renters can open their portals and pay as usual. No extra step on your side.
      </p>
      <p style="margin:24px 0;">
        <a href="${escapeHtml(appUrl)}/dashboard"
           style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:600;">
          Go to dashboard
        </a>
      </p>
    </div>
  `;

  console.log({ ownerId: owner.id, to, standing: owner.workspaceStanding, salon });
  console.log(
    `Sending via ${host}:${port} secure=${secure} requireTLS=${requireTLS} mode=${mode || "AUTO"} from=${fromEmail} …`,
  );

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    ...(requireTLS ? { requireTLS: true } : {}),
    auth: { user, pass },
    connectionTimeout: 20_000,
    greetingTimeout: 20_000,
    socketTimeout: 30_000,
  });

  const info = await transporter.sendMail({
    from: `"${fromName}" <${fromEmail}>`,
    to,
    subject,
    html,
  });

  console.log({ ok: true, messageId: info.messageId, response: info.response });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });
