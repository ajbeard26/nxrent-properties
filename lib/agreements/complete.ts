import { prisma } from "@/lib/prisma";
import { recordAgreementAudit } from "@/lib/agreements/audit";
import { notifyAgreementLifecycle } from "@/lib/agreements/lifecycle-notify";
import { renderAgreementCertificatePdf, renderAgreementFinalPdf } from "@/lib/agreements/pdf";
import { writeAgreementPdf } from "@/lib/agreements/storage";
import { revokeDocumentSignTokens } from "@/lib/agreements/tokens";

/** After a recipient signs/declines, refresh document status and finalize PDFs when complete. */
export async function syncAgreementDocumentStatus(documentId: string): Promise<string> {
  const doc = await prisma.agreementDocument.findUnique({
    where: { id: documentId },
    select: {
      id: true,
      ownerId: true,
      title: true,
      status: true,
      contentHash: true,
      sentAt: true,
      finalizedPdfPath: true,
      owner: { select: { salonName: true, name: true } },
      recipients: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          status: true,
          signedName: true,
          signatureMethod: true,
          signatureData: true,
          signedAt: true,
          declinedAt: true,
        },
      },
      versions: {
        orderBy: { version: "desc" },
        take: 1,
        select: { bodyHtml: true, contentHash: true },
      },
      auditEvents: {
        orderBy: { createdAt: "asc" },
        select: { createdAt: true, eventType: true, actorLabel: true },
      },
    },
  });
  if (!doc) return "MISSING";
  if (["CANCELED", "EXPIRED", "ARCHIVED", "COMPLETED"].includes(doc.status)) {
    return doc.status;
  }

  if (doc.recipients.some((r) => r.status === "DECLINED")) {
    await prisma.agreementDocument.update({
      where: { id: doc.id },
      data: { status: "DECLINED", lastActivityAt: new Date() },
    });
    await revokeDocumentSignTokens(doc.id);
    // Decline emails are sent from declineAgreementSignature (includes reason).
    return "DECLINED";
  }

  const required = doc.recipients.filter((r) => r.role === "RENTER" || r.role === "OWNER" || r.role === "COUNTERSIGNER");
  const pool = required.length > 0 ? required : doc.recipients;
  const signedCount = pool.filter((r) => r.status === "SIGNED").length;
  const allSigned = pool.length > 0 && signedCount === pool.length;

  if (!allSigned) {
    const next = signedCount > 0 ? "PARTIAL" : "AWAITING";
    if (doc.status !== next) {
      await prisma.agreementDocument.update({
        where: { id: doc.id },
        data: { status: next, lastActivityAt: new Date() },
      });
    }
    return next;
  }

  const completedAt = new Date();
  const salonName = doc.owner.salonName?.trim() || doc.owner.name?.trim() || "Salon";
  const bodyHtml = doc.versions[0]?.bodyHtml || "<p></p>";
  const contentHash = doc.contentHash || doc.versions[0]?.contentHash || null;
  const signers = pool.map((r) => ({
    name: r.name,
    email: r.email,
    role: r.role,
    signedName: r.signedName,
    signatureMethod: r.signatureMethod,
    signatureData: r.signatureData,
    signedAt: r.signedAt,
  }));

  const [finalBuf, certBuf] = await Promise.all([
    renderAgreementFinalPdf({
      title: doc.title,
      salonName,
      bodyHtml,
      signers,
      contentHash,
      completedAt,
    }),
    renderAgreementCertificatePdf({
      title: doc.title,
      salonName,
      documentId: doc.id,
      contentHash,
      sentAt: doc.sentAt,
      completedAt,
      signers,
      auditLines: doc.auditEvents.map((e) => ({
        at: e.createdAt,
        eventType: e.eventType,
        actorLabel: e.actorLabel,
      })),
    }),
  ]);

  const [finalPath, certPath] = await Promise.all([
    writeAgreementPdf(doc.ownerId, doc.id, "final", finalBuf),
    writeAgreementPdf(doc.ownerId, doc.id, "certificate", certBuf),
  ]);

  await prisma.agreementDocument.update({
    where: { id: doc.id },
    data: {
      status: "COMPLETED",
      completedAt,
      lastActivityAt: completedAt,
      finalizedPdfPath: finalPath,
      certificatePdfPath: certPath,
      contentHash,
    },
  });

  await revokeDocumentSignTokens(doc.id);
  await recordAgreementAudit({
    documentId: doc.id,
    eventType: "COMPLETED",
    actorLabel: "NXRENT",
    metadata: { finalizedPdfPath: finalPath, certificatePdfPath: certPath },
  });

  await notifyAgreementLifecycle({
    documentId: doc.id,
    kind: "completed",
  }).catch(() => {});

  return "COMPLETED";
}
