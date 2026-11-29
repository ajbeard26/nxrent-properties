import { prisma } from "@/lib/prisma";
import { recordAgreementAudit } from "@/lib/agreements/audit";
import { sendAgreementSignInviteEmail } from "@/lib/email";
import { resolveSmsOwnerGate, sendTenantSms, tenantSmsConsentOk } from "@/lib/sms";

/** Email always; SMS for RENTER when consented + Growth+ SMS path allows it. */
export async function deliverAgreementInvite(opts: {
  ownerId: string;
  documentId: string;
  recipientId: string;
  recipientName: string;
  recipientEmail: string;
  recipientRole: string;
  tenantId?: string | null;
  salonName: string;
  documentTitle: string;
  signUrl: string;
  expiresAt: Date;
  reminder?: boolean;
}): Promise<{ emailDelivered: boolean; smsDelivered: boolean }> {
  const mail = await sendAgreementSignInviteEmail({
    to: opts.recipientEmail,
    recipientName: opts.recipientName,
    salonName: opts.salonName,
    documentTitle: opts.documentTitle,
    signUrl: opts.signUrl,
    expiresAt: opts.expiresAt,
    ownerId: opts.ownerId,
    role: opts.recipientRole,
    reminder: opts.reminder,
  });

  if (mail.ok) {
    await recordAgreementAudit({
      documentId: opts.documentId,
      eventType: "INVITE_DELIVERED",
      actorLabel: "NXRENT",
      recipientId: opts.recipientId,
      metadata: {
        email: opts.recipientEmail,
        channel: "email",
        reminder: Boolean(opts.reminder),
      },
    });
  }

  let smsDelivered = false;
  if (opts.recipientRole === "RENTER" && opts.tenantId) {
    const [ownerGate, tenant] = await Promise.all([
      resolveSmsOwnerGate(opts.ownerId),
      prisma.tenant.findFirst({
        where: { id: opts.tenantId, location: { ownerId: opts.ownerId } },
        select: {
          phone: true,
          smsNotificationsEnabled: true,
          smsConsentAt: true,
          phoneVerifiedAt: true,
          userId: true,
        },
      }),
    ]);

    if (ownerGate && tenant && tenantSmsConsentOk(tenant)) {
      const shortTitle =
        opts.documentTitle.length > 40 ? `${opts.documentTitle.slice(0, 37)}…` : opts.documentTitle;
      const body = opts.reminder
        ? `${opts.salonName}: reminder — please sign “${shortTitle}”: ${opts.signUrl}`
        : `${opts.salonName}: signature requested for “${shortTitle}”: ${opts.signUrl}`;

      const sms = await sendTenantSms({
        owner: ownerGate,
        eventType: "tenant.agreement.signature_requested",
        type: opts.reminder ? "sms_agreement_sign_reminder" : "sms_agreement_sign_invite",
        tenant,
        body,
      });
      smsDelivered = sms.ok;
      if (sms.ok) {
        await recordAgreementAudit({
          documentId: opts.documentId,
          eventType: "INVITE_DELIVERED",
          actorLabel: "NXRENT",
          recipientId: opts.recipientId,
          metadata: {
            channel: "sms",
            reminder: Boolean(opts.reminder),
          },
        });
      }
    }
  }

  return { emailDelivered: mail.ok, smsDelivered };
}
