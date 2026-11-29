import { prisma } from "@/lib/prisma";
import { deliverAgreementInvite } from "@/lib/agreements/invite-channels";
import {
  AGREEMENT_SIGN_TOKEN_TTL_MS,
  issueAgreementSignToken,
} from "@/lib/agreements/tokens";
import { appHref } from "@/lib/site-urls";

/**
 * After a signature, invite recipients whose signOrder is now unblocked
 * (all lower orders signed) and who have not been invited yet (no active token).
 */
export async function inviteNewlyEligibleSigners(documentId: string): Promise<number> {
  const doc = await prisma.agreementDocument.findUnique({
    where: { id: documentId },
    select: {
      id: true,
      title: true,
      status: true,
      expiresAt: true,
      ownerId: true,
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
          tokens: {
            where: { revokedAt: null, expiresAt: { gt: new Date() } },
            select: { id: true },
            take: 1,
          },
        },
      },
    },
  });
  if (!doc || !["AWAITING", "PARTIAL"].includes(doc.status)) return 0;

  const salonName = doc.owner.salonName?.trim() || doc.owner.name?.trim() || "Salon";
  const now = new Date();
  const tokenExpiresAt = new Date(
    Math.min(
      doc.expiresAt?.getTime() ?? now.getTime() + AGREEMENT_SIGN_TOKEN_TTL_MS,
      now.getTime() + AGREEMENT_SIGN_TOKEN_TTL_MS,
    ),
  );

  let invited = 0;
  for (const recipient of doc.recipients) {
    if (["SIGNED", "DECLINED"].includes(recipient.status)) continue;
    const myOrder = recipient.signOrder ?? 1;
    const priorUnsigned = doc.recipients.some(
      (r) =>
        r.id !== recipient.id &&
        (r.signOrder ?? 1) < myOrder &&
        r.status !== "SIGNED" &&
        r.status !== "DECLINED",
    );
    if (priorUnsigned) continue;
    // Already has an active token → was invited at send (or reminded).
    if (recipient.tokens.length > 0) continue;

    const rawToken = await issueAgreementSignToken(recipient.id, tokenExpiresAt);
    const signUrl = appHref(`/sign/${encodeURIComponent(rawToken)}`);
    await deliverAgreementInvite({
      ownerId: doc.ownerId,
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
    });
    invited += 1;
  }

  if (invited > 0) {
    await prisma.agreementDocument.update({
      where: { id: doc.id },
      data: { lastActivityAt: now },
    });
  }
  return invited;
}
