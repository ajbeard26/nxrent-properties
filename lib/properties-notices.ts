import "server-only";

import { prisma } from "@/lib/prisma";
import { escapeEmailHtml, sendEmail } from "@/lib/email";

function noticeIdempotencyKey(noticeId: string, recipientId: string): string {
  return `prop-notice:${noticeId}:${recipientId}`;
}

export async function publishPropertyNotice(opts: {
  ownerId: string;
  noticeId: string;
  actorUserId: string | null;
}): Promise<{ ok: true; queued: number } | { error: string; status: number }> {
  const notice = await prisma.propertyNotice.findFirst({
    where: { id: opts.noticeId, ownerId: opts.ownerId },
    select: {
      id: true,
      status: true,
      leaseId: true,
      title: true,
      body: true,
      lease: {
        select: {
          tenants: {
            select: {
              tenant: { select: { id: true, email: true, archivedAt: true } },
            },
          },
        },
      },
    },
  });
  if (!notice) return { error: "Notice not found", status: 404 };
  if (notice.status === "PUBLISHED") return { ok: true, queued: 0 };
  if (notice.status === "ARCHIVED") return { error: "Archived notices cannot be published", status: 400 };

  const parties = notice.lease.tenants
    .map((row) => row.tenant)
    .filter((t) => !t.archivedAt && t.email.trim());

  if (parties.length === 0) {
    return { error: "Lease has no active tenants to notify", status: 400 };
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.propertyNotice.update({
      where: { id: notice.id },
      data: { status: "PUBLISHED", publishedAt: now },
    });

    for (const tenant of parties) {
      const recipient = await tx.propertyNoticeRecipient.upsert({
        where: { noticeId_tenantId: { noticeId: notice.id, tenantId: tenant.id } },
        create: {
          noticeId: notice.id,
          tenantId: tenant.id,
          email: tenant.email.trim().toLowerCase(),
        },
        update: { email: tenant.email.trim().toLowerCase() },
        select: { id: true, email: true },
      });

      await tx.propertyNoticeEmail.upsert({
        where: { idempotencyKey: noticeIdempotencyKey(notice.id, recipient.id) },
        create: {
          ownerId: opts.ownerId,
          noticeId: notice.id,
          recipientId: recipient.id,
          toEmail: recipient.email,
          status: "QUEUED",
          idempotencyKey: noticeIdempotencyKey(notice.id, recipient.id),
        },
        update: {},
      });
    }
  });

  const queued = await prisma.propertyNoticeEmail.count({
    where: { noticeId: notice.id, status: "QUEUED" },
  });
  return { ok: true, queued };
}

export async function sendPropertyNoticeEmailRow(rowId: string): Promise<"sent" | "failed" | "skipped"> {
  const row = await prisma.propertyNoticeEmail.findUnique({
    where: { id: rowId },
    select: {
      id: true,
      ownerId: true,
      toEmail: true,
      status: true,
      attempts: true,
      notice: {
        select: {
          title: true,
          body: true,
          status: true,
        },
      },
      owner: {
        select: {
          propertiesModuleEnabled: true,
          propertyPortalConfig: {
            select: {
              portalDisplayName: true,
              tenantSignInUrl: true,
              noticeSenderName: true,
              noticeFromAddress: true,
              noticeFromVerification: true,
              replyToAddress: true,
            },
          },
        },
      },
    },
  });

  if (!row) return "skipped";
  if (row.status !== "SENDING") return "skipped";
  if (!row.owner.propertiesModuleEnabled) {
    await prisma.propertyNoticeEmail.update({
      where: { id: row.id },
      data: { status: "PAUSED", pausedAt: new Date(), lastError: "Properties module disabled" },
    });
    return "skipped";
  }
  if (row.notice.status !== "PUBLISHED") {
    await prisma.propertyNoticeEmail.update({
      where: { id: row.id },
      data: { status: "FAILED", lastError: "Notice is not published" },
    });
    return "failed";
  }

  const cfg = row.owner.propertyPortalConfig;
  const isDev = process.env.NODE_ENV !== "production";
  const fromVerified = cfg?.noticeFromVerification === "VERIFIED" && Boolean(cfg.noticeFromAddress);

  if (!fromVerified && !isDev) {
    await prisma.propertyNoticeEmail.update({
      where: { id: row.id },
      data: {
        status: "FAILED",
        lastError: "Notice From address is not verified",
        attempts: row.attempts + 1,
      },
    });
    return "failed";
  }

  const displayName = cfg?.portalDisplayName?.trim() || "Property management";
  const senderName = cfg?.noticeSenderName?.trim() || displayName;
  const signInUrl = cfg?.tenantSignInUrl?.trim() || "";
  const subject = `[${displayName}] ${row.notice.title}`;
  const safeTitle = escapeEmailHtml(row.notice.title);
  const safeBody = escapeEmailHtml(row.notice.body).replace(/\n/g, "<br/>");
  const portalLink = signInUrl
    ? `<p style="margin:24px 0 0"><a href="${escapeEmailHtml(signInUrl)}" style="color:#2563eb">Sign in to view your full notice and account</a></p>`
    : "";

  const html = `
    <div style="font-family:system-ui,sans-serif;line-height:1.5;color:#0f172a">
      <p style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#64748b;font-weight:700">${escapeEmailHtml(displayName)}</p>
      <h1 style="font-size:20px;margin:8px 0 16px">${safeTitle}</h1>
      <div>${safeBody}</div>
      ${portalLink}
      <p style="margin-top:28px;font-size:12px;color:#64748b">This message was sent by ${escapeEmailHtml(senderName)} via NXRENT Properties. Account details stay in the tenant portal.</p>
    </div>
  `;

  const result = await sendEmail({
    to: row.toEmail,
    subject,
    html,
    text: `${row.notice.title}\n\n${row.notice.body}${signInUrl ? `\n\nSign in: ${signInUrl}` : ""}`,
    type: "property_notice",
    ownerId: row.ownerId,
    replyTo: cfg?.replyToAddress || undefined,
    fromName: fromVerified ? senderName : undefined,
    fromEmail: fromVerified ? cfg?.noticeFromAddress || undefined : undefined,
    requireSmtp: true,
  });

  if (!result.ok) {
    await prisma.propertyNoticeEmail.update({
      where: { id: row.id },
      data: {
        status: "FAILED",
        lastError: (result.error || "Send failed").slice(0, 1000),
        attempts: row.attempts + 1,
      },
    });
    return "failed";
  }

  await prisma.propertyNoticeEmail.update({
    where: { id: row.id },
    data: {
      status: "SENT",
      sentAt: new Date(),
      attempts: row.attempts + 1,
      lastError: null,
    },
  });
  return "sent";
}
