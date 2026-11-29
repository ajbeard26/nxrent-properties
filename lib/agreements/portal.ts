import { prisma } from "@/lib/prisma";
import {
  AGREEMENT_SIGN_TOKEN_TTL_MS,
  generateAgreementSignToken,
  hashAgreementSignToken,
} from "@/lib/agreements/tokens";
import { isAgreementsFeatureEnabled } from "@/lib/agreements/feature";
import { agreementStatusLabel, agreementTypeLabel } from "@/lib/agreements/status";

export type PortalPendingAgreement = {
  documentId: string;
  recipientId: string;
  title: string;
  agreementTypeLabel: string;
  status: string;
  statusLabel: string;
  salonName: string;
  expiresAt: string | null;
  sentAt: string | null;
};

export type PortalAgreement = {
  documentId: string;
  title: string;
  agreementTypeLabel: string;
  status: string;
  statusLabel: string;
  sentAt: string | null;
  completedAt: string | null;
  lastActivityAt: string;
  canDownload: boolean;
};

/** Sent agreement history visible to the renter, including completed envelopes. */
export async function listPortalAgreements(tenantId: string): Promise<PortalAgreement[]> {
  const featureOn = await isAgreementsFeatureEnabled();
  if (!featureOn) return [];

  const rows = await prisma.agreementDocument.findMany({
    where: {
      archivedAt: null,
      sentAt: { not: null },
      OR: [
        { tenantId },
        { recipients: { some: { tenantId, role: "RENTER" } } },
      ],
    },
    orderBy: { lastActivityAt: "desc" },
    take: 100,
    select: {
      id: true,
      title: true,
      agreementType: true,
      status: true,
      sentAt: true,
      completedAt: true,
      lastActivityAt: true,
      finalizedPdfPath: true,
    },
  });

  return rows.map((document) => ({
    documentId: document.id,
    title: document.title,
    agreementTypeLabel: agreementTypeLabel(document.agreementType),
    status: document.status,
    statusLabel: agreementStatusLabel(document.status),
    sentAt: document.sentAt?.toISOString() ?? null,
    completedAt: document.completedAt?.toISOString() ?? null,
    lastActivityAt: document.lastActivityAt.toISOString(),
    canDownload: document.status === "COMPLETED" && Boolean(document.finalizedPdfPath),
  }));
}

/** Pending envelope rows for a renter (no raw tokens). */
export async function listPortalPendingAgreements(tenantId: string): Promise<PortalPendingAgreement[]> {
  const featureOn = await isAgreementsFeatureEnabled();
  if (!featureOn) return [];

  const rows = await prisma.agreementRecipient.findMany({
    where: {
      tenantId,
      role: "RENTER",
      status: { in: ["PENDING", "VIEWED", "CONSENTED"] },
      document: {
        status: { in: ["AWAITING", "PARTIAL"] },
        archivedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
    },
    orderBy: { updatedAt: "desc" },
    take: 20,
    select: {
      id: true,
      document: {
        select: {
          id: true,
          title: true,
          agreementType: true,
          status: true,
          expiresAt: true,
          sentAt: true,
          owner: { select: { salonName: true, name: true } },
        },
      },
    },
  });

  return rows.map((r) => ({
    documentId: r.document.id,
    recipientId: r.id,
    title: r.document.title,
    agreementTypeLabel: agreementTypeLabel(r.document.agreementType),
    status: r.document.status,
    statusLabel: agreementStatusLabel(r.document.status),
    salonName: r.document.owner.salonName?.trim() || r.document.owner.name?.trim() || "Salon",
    expiresAt: r.document.expiresAt?.toISOString() ?? null,
    sentAt: r.document.sentAt?.toISOString() ?? null,
  }));
}

/**
 * Issue or reuse an active signing token for a portal renter on a pending agreement.
 * Returns the raw token for redirect to /sign/[token].
 */
export async function issuePortalAgreementSignToken(opts: {
  tenantId: string;
  documentId: string;
}): Promise<{ ok: true; rawToken: string } | { ok: false; error: string; status: number }> {
  const featureOn = await isAgreementsFeatureEnabled();
  if (!featureOn) {
    return { ok: false, error: "Agreements are not available.", status: 403 };
  }

  const recipient = await prisma.agreementRecipient.findFirst({
    where: {
      tenantId: opts.tenantId,
      documentId: opts.documentId,
      role: "RENTER",
      status: { in: ["PENDING", "VIEWED", "CONSENTED"] },
      document: {
        status: { in: ["AWAITING", "PARTIAL"] },
        archivedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
    },
    select: {
      id: true,
      document: { select: { expiresAt: true } },
      tokens: {
        where: { revokedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true, tokenHash: true, expiresAt: true },
      },
    },
  });

  if (!recipient) {
    return { ok: false, error: "No pending signature request found.", status: 404 };
  }

  // Prefer issuing a fresh token so we never need to reverse a hash.
  const now = new Date();
  const tokenExpiresAt = new Date(
    Math.min(
      recipient.document.expiresAt?.getTime() ?? now.getTime() + AGREEMENT_SIGN_TOKEN_TTL_MS,
      now.getTime() + AGREEMENT_SIGN_TOKEN_TTL_MS,
    ),
  );

  // Revoke prior active tokens so only the portal-issued link remains.
  if (recipient.tokens.length > 0) {
    await prisma.agreementSignToken.updateMany({
      where: { recipientId: recipient.id, revokedAt: null },
      data: { revokedAt: now },
    });
  }

  const raw = generateAgreementSignToken();
  await prisma.agreementSignToken.create({
    data: {
      recipientId: recipient.id,
      tokenHash: hashAgreementSignToken(raw),
      expiresAt: tokenExpiresAt,
    },
  });

  return { ok: true, rawToken: raw };
}
