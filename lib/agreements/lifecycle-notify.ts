import { prisma } from "@/lib/prisma";
import { recordAgreementAudit } from "@/lib/agreements/audit";
import {
  sendAgreementCanceledEmail,
  sendAgreementCompletedEmail,
  sendAgreementDeclinedEmail,
  sendAgreementPartySignedEmail,
} from "@/lib/email";
import { resolveSmsOwnerGate, sendTenantSms, tenantSmsConsentOk } from "@/lib/sms";
import { appHref } from "@/lib/site-urls";

type AgreementLifecycleKind = "party_signed" | "completed" | "declined" | "canceled";

type RecipientRow = {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  tenantId: string | null;
};

async function maybeSmsRenter(opts: {
  ownerId: string;
  documentId: string;
  recipient: RecipientRow;
  salonName: string;
  documentTitle: string;
  kind: Exclude<AgreementLifecycleKind, "party_signed">;
}) {
  if (opts.recipient.role !== "RENTER" || !opts.recipient.tenantId) return false;

  const eventType =
    opts.kind === "completed"
      ? "tenant.agreement.completed"
      : opts.kind === "declined"
        ? "tenant.agreement.declined"
        : "tenant.agreement.canceled";

  const [ownerGate, tenant] = await Promise.all([
    resolveSmsOwnerGate(opts.ownerId),
    prisma.tenant.findFirst({
      where: { id: opts.recipient.tenantId, location: { ownerId: opts.ownerId } },
      select: {
        phone: true,
        smsNotificationsEnabled: true,
        smsConsentAt: true,
        phoneVerifiedAt: true,
        userId: true,
      },
    }),
  ]);
  if (!ownerGate || !tenant || !tenantSmsConsentOk(tenant)) return false;

  const shortTitle =
    opts.documentTitle.length > 40 ? `${opts.documentTitle.slice(0, 37)}…` : opts.documentTitle;
  const body =
    opts.kind === "completed"
      ? `${opts.salonName}: “${shortTitle}” is fully signed. Open NXRENT for your copy.`
      : opts.kind === "declined"
        ? `${opts.salonName}: “${shortTitle}” was declined. Signing is closed.`
        : `${opts.salonName}: “${shortTitle}” was canceled. You no longer need to sign.`;

  const sms = await sendTenantSms({
    owner: ownerGate,
    eventType,
    type: `sms_agreement_${opts.kind}`,
    tenant,
    body,
  });
  if (sms.ok) {
    await recordAgreementAudit({
      documentId: opts.documentId,
      eventType: "INVITE_DELIVERED",
      actorLabel: "NXRENT",
      recipientId: opts.recipient.id,
      metadata: { channel: "sms", lifecycle: opts.kind },
    }).catch(() => {});
  }
  return sms.ok;
}

function openUrlForRecipient(documentId: string, role: string) {
  if (role === "RENTER") return appHref("/portal/documents");
  return appHref(`/agreements/${encodeURIComponent(documentId)}`);
}

/**
 * Email (all parties) + SMS (consenting renters) for agreement lifecycle events.
 * Fire-and-forget safe — callers should `.catch(() => {})`.
 */
export async function notifyAgreementLifecycle(opts: {
  documentId: string;
  kind: AgreementLifecycleKind;
  actorRecipientId?: string | null;
  actorLabel?: string | null;
  reason?: string | null;
}): Promise<{ emailed: number; sms: number }> {
  const doc = await prisma.agreementDocument.findUnique({
    where: { id: opts.documentId },
    select: {
      id: true,
      ownerId: true,
      title: true,
      status: true,
      owner: { select: { salonName: true, name: true } },
      recipients: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          status: true,
          tenantId: true,
        },
      },
    },
  });
  if (!doc) return { emailed: 0, sms: 0 };

  const salonName = doc.owner.salonName?.trim() || doc.owner.name?.trim() || "Salon";
  const title = doc.title;
  const actor =
    opts.actorLabel?.trim() ||
    doc.recipients.find((r) => r.id === opts.actorRecipientId)?.name ||
    "A party";

  let emailed = 0;
  let sms = 0;

  const recipients = doc.recipients.filter((r) => r.email.trim());

  if (opts.kind === "party_signed") {
    // Notify everyone except the signer (owner + other pending parties).
    for (const r of recipients) {
      if (r.id === opts.actorRecipientId) continue;
      const mail = await sendAgreementPartySignedEmail({
        to: r.email,
        recipientName: r.name,
        salonName,
        documentTitle: title,
        actorLabel: actor,
        ownerId: doc.ownerId,
        openUrl: openUrlForRecipient(doc.id, r.role),
      });
      if (mail.ok) {
        emailed += 1;
        await recordAgreementAudit({
          documentId: doc.id,
          eventType: "INVITE_DELIVERED",
          actorLabel: "NXRENT",
          recipientId: r.id,
          metadata: { channel: "email", lifecycle: "party_signed" },
        }).catch(() => {});
      }
    }
    return { emailed, sms };
  }

  if (opts.kind === "completed") {
    for (const r of recipients) {
      const mail = await sendAgreementCompletedEmail({
        to: r.email,
        recipientName: r.name,
        salonName,
        documentTitle: title,
        ownerId: doc.ownerId,
        openUrl: openUrlForRecipient(doc.id, r.role),
      });
      if (mail.ok) {
        emailed += 1;
        await recordAgreementAudit({
          documentId: doc.id,
          eventType: "INVITE_DELIVERED",
          actorLabel: "NXRENT",
          recipientId: r.id,
          metadata: { channel: "email", lifecycle: "completed" },
        }).catch(() => {});
      }
      if (await maybeSmsRenter({ ownerId: doc.ownerId, documentId: doc.id, recipient: r, salonName, documentTitle: title, kind: "completed" })) {
        sms += 1;
      }
    }
    return { emailed, sms };
  }

  if (opts.kind === "declined") {
    for (const r of recipients) {
      if (r.id === opts.actorRecipientId) continue;
      const mail = await sendAgreementDeclinedEmail({
        to: r.email,
        recipientName: r.name,
        salonName,
        documentTitle: title,
        actorLabel: actor,
        reason: opts.reason,
        ownerId: doc.ownerId,
        openUrl: openUrlForRecipient(doc.id, r.role),
      });
      if (mail.ok) {
        emailed += 1;
        await recordAgreementAudit({
          documentId: doc.id,
          eventType: "INVITE_DELIVERED",
          actorLabel: "NXRENT",
          recipientId: r.id,
          metadata: { channel: "email", lifecycle: "declined" },
        }).catch(() => {});
      }
      if (await maybeSmsRenter({ ownerId: doc.ownerId, documentId: doc.id, recipient: r, salonName, documentTitle: title, kind: "declined" })) {
        sms += 1;
      }
    }
    return { emailed, sms };
  }

  // canceled — notify all recipients who had been invited (any non-draft status).
  for (const r of recipients) {
    const mail = await sendAgreementCanceledEmail({
      to: r.email,
      recipientName: r.name,
      salonName,
      documentTitle: title,
      ownerId: doc.ownerId,
      reason: opts.reason,
    });
    if (mail.ok) {
      emailed += 1;
      await recordAgreementAudit({
        documentId: doc.id,
        eventType: "INVITE_DELIVERED",
        actorLabel: "NXRENT",
        recipientId: r.id,
        metadata: { channel: "email", lifecycle: "canceled" },
      }).catch(() => {});
    }
    if (await maybeSmsRenter({ ownerId: doc.ownerId, documentId: doc.id, recipient: r, salonName, documentTitle: title, kind: "canceled" })) {
      sms += 1;
    }
  }

  return { emailed, sms };
}
