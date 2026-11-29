import { prisma } from "@/lib/prisma";
import { isAgreementsFeatureEnabled } from "@/lib/agreements/feature";
import { recordAgreementAudit } from "@/lib/agreements/audit";
import {
  AGREEMENT_SIGN_TOKEN_TTL_MS,
  issueAgreementSignToken,
  revokeRecipientSignTokens,
} from "@/lib/agreements/tokens";
import { deliverAgreementInvite } from "@/lib/agreements/invite-channels";
import { appHref } from "@/lib/site-urls";

const FIRST_REMINDER_AFTER_MS = 2 * 24 * 60 * 60 * 1000;
const REMINDER_GAP_MS = 3 * 24 * 60 * 60 * 1000;
const MAX_REMINDERS_PER_RECIPIENT = 3;

async function expireStaleAgreementDocuments(limit = 200): Promise<{ expired: number }> {
  const now = new Date();
  const stale = await prisma.agreementDocument.findMany({
    where: {
      status: { in: ["AWAITING", "PARTIAL"] },
      expiresAt: { lt: now },
      archivedAt: null,
    },
    take: limit,
    select: { id: true },
  });
  if (stale.length === 0) return { expired: 0 };

  for (const doc of stale) {
    await prisma.agreementDocument.update({
      where: { id: doc.id },
      data: { status: "EXPIRED", lastActivityAt: now },
    });
    await revokeRecipientSignTokens(doc.id).catch(() => {});
    await recordAgreementAudit({
      documentId: doc.id,
      eventType: "CANCELED",
      actorLabel: "NXRENT",
      metadata: { reason: "expired" },
    }).catch(() => {});
  }

  return { expired: stale.length };
}

async function reminderCountForRecipient(documentId: string, recipientId: string) {
  return prisma.agreementAuditEvent.count({
    where: {
      documentId,
      recipientId,
      eventType: "REMINDER_SENT",
    },
  });
}

async function lastReminderAt(documentId: string, recipientId: string): Promise<Date | null> {
  const row = await prisma.agreementAuditEvent.findFirst({
    where: { documentId, recipientId, eventType: "REMINDER_SENT" },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  return row?.createdAt ?? null;
}

type RemindRecipientResult =
  | { ok: true; email: string; delivered: boolean; smsDelivered?: boolean }
  | { ok: false; error: string; status: number; code?: string };

/** Re-issue a signing token and email one pending recipient (or all pending). */
export async function remindAgreementRecipients(opts: {
  documentId: string;
  ownerId: string;
  recipientId?: string | null;
  actorLabel?: string | null;
  actorUserId?: string | null;
  /** When true, skip the day-gap throttle (manual owner resend). */
  force?: boolean;
}): Promise<{ ok: true; results: RemindRecipientResult[] } | { ok: false; error: string; status: number; code?: string }> {
  const doc = await prisma.agreementDocument.findFirst({
    where: { id: opts.documentId, ownerId: opts.ownerId },
    select: {
      id: true,
      title: true,
      status: true,
      sentAt: true,
      expiresAt: true,
      owner: { select: { salonName: true, name: true } },
      recipients: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          status: true,
          signOrder: true,
          tenantId: true,
        },
      },
    },
  });
  if (!doc) return { ok: false, error: "Agreement not found.", status: 404 };
  if (!["AWAITING", "PARTIAL"].includes(doc.status)) {
    return { ok: false, error: "Only pending agreements can be reminded.", code: "NOT_OPEN", status: 409 };
  }
  if (doc.expiresAt && doc.expiresAt.getTime() < Date.now()) {
    return { ok: false, error: "This agreement has expired.", code: "EXPIRED", status: 409 };
  }

  const pendingPool = doc.recipients.filter((r) => {
    if (opts.recipientId && r.id !== opts.recipientId) return false;
    return ["PENDING", "VIEWED", "CONSENTED"].includes(r.status);
  });
  const eligible = pendingPool.filter((recipient) => {
    const myOrder = recipient.signOrder ?? 1;
    return !doc.recipients.some(
      (r) =>
        r.id !== recipient.id &&
        (r.signOrder ?? 1) < myOrder &&
        r.status !== "SIGNED" &&
        r.status !== "DECLINED",
    );
  });
  if (eligible.length === 0) {
    return { ok: false, error: "No pending recipients to remind.", status: 400 };
  }

  const salonName = doc.owner.salonName?.trim() || doc.owner.name?.trim() || "Salon";
  const now = new Date();
  const tokenExpiresAt = new Date(
    Math.min(
      doc.expiresAt?.getTime() ?? now.getTime() + AGREEMENT_SIGN_TOKEN_TTL_MS,
      now.getTime() + AGREEMENT_SIGN_TOKEN_TTL_MS,
    ),
  );

  const results: RemindRecipientResult[] = [];

  for (const recipient of eligible) {
    if (["SIGNED", "DECLINED"].includes(recipient.status)) {
      results.push({ ok: false, error: "Recipient already finished.", status: 409 });
      continue;
    }

    const count = await reminderCountForRecipient(doc.id, recipient.id);
    if (!opts.force && count >= MAX_REMINDERS_PER_RECIPIENT) {
      results.push({
        ok: false,
        error: "Reminder limit reached for this recipient.",
        code: "REMINDER_LIMIT",
        status: 429,
      });
      continue;
    }

    if (!opts.force) {
      const last = await lastReminderAt(doc.id, recipient.id);
      const anchor = last ?? doc.sentAt ?? now;
      const waitMs = last ? REMINDER_GAP_MS : FIRST_REMINDER_AFTER_MS;
      if (now.getTime() - anchor.getTime() < waitMs) {
        results.push({
          ok: false,
          error: "Too soon to remind this recipient again.",
          code: "REMINDER_COOLDOWN",
          status: 429,
        });
        continue;
      }
    }

    await revokeRecipientSignTokens(recipient.id);
    const rawToken = await issueAgreementSignToken(recipient.id, tokenExpiresAt);
    const signUrl = appHref(`/sign/${encodeURIComponent(rawToken)}`);
    const delivered = await deliverAgreementInvite({
      ownerId: opts.ownerId,
      documentId: doc.id,
      recipientId: recipient.id,
      recipientName: recipient.name,
      recipientEmail: recipient.email,
      recipientRole: recipient.role,
      tenantId: recipient.tenantId,
      salonName,
      documentTitle: doc.title,
      signUrl,
      expiresAt: doc.expiresAt ?? tokenExpiresAt,
      reminder: true,
    });

    await recordAgreementAudit({
      documentId: doc.id,
      eventType: "REMINDER_SENT",
      actorLabel: opts.actorLabel || "NXRENT",
      actorUserId: opts.actorUserId,
      recipientId: recipient.id,
      metadata: {
        email: recipient.email,
        delivered: delivered.emailDelivered,
        smsDelivered: delivered.smsDelivered,
        force: Boolean(opts.force),
      },
    });

    await prisma.agreementDocument.update({
      where: { id: doc.id },
      data: { lastActivityAt: now },
    });

    results.push({
      ok: true,
      email: recipient.email,
      delivered: delivered.emailDelivered,
      smsDelivered: delivered.smsDelivered,
    });
  }

  return { ok: true, results };
}

/** Daily cron: expire stale envelopes + auto-remind pending signers. */
export async function runAgreementSignReminderJob(): Promise<{
  featureEnabled: boolean;
  expired: number;
  reminded: number;
  skipped: number;
  errors: number;
}> {
  const featureOn = await isAgreementsFeatureEnabled();
  if (!featureOn) {
    return { featureEnabled: false, expired: 0, reminded: 0, skipped: 0, errors: 0 };
  }

  const { expired } = await expireStaleAgreementDocuments();

  const openDocs = await prisma.agreementDocument.findMany({
    where: {
      status: { in: ["AWAITING", "PARTIAL"] },
      archivedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      sentAt: { lte: new Date(Date.now() - FIRST_REMINDER_AFTER_MS) },
    },
    take: 100,
    orderBy: { lastActivityAt: "asc" },
    select: { id: true, ownerId: true },
  });

  let reminded = 0;
  let skipped = 0;
  let errors = 0;

  for (const doc of openDocs) {
    const result = await remindAgreementRecipients({
      documentId: doc.id,
      ownerId: doc.ownerId,
      actorLabel: "NXRENT",
      force: false,
    });
    if (!result.ok) {
      errors += 1;
      continue;
    }
    for (const r of result.results) {
      if (r.ok && r.delivered) reminded += 1;
      else if (!r.ok && r.code === "REMINDER_COOLDOWN") skipped += 1;
      else if (!r.ok && r.code === "REMINDER_LIMIT") skipped += 1;
      else if (!r.ok) errors += 1;
      else skipped += 1;
    }
  }

  return { featureEnabled: true, expired, reminded, skipped, errors };
}
