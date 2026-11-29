import { createHash, randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";

export const AGREEMENT_SIGN_TOKEN_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const AGREEMENT_SIGN_TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;

export function hashAgreementSignToken(raw: string): string {
  return createHash("sha256").update(raw, "utf8").digest("hex");
}

export function generateAgreementSignToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashAgreementIp(ip: string | null | undefined): string | null {
  const value = String(ip || "").trim();
  if (!value || value === "unknown") return null;
  return createHash("sha256").update(`nxrent-agreement-ip:${value}`, "utf8").digest("hex");
}

export async function issueAgreementSignToken(recipientId: string, expiresAt: Date) {
  const raw = generateAgreementSignToken();
  await prisma.agreementSignToken.create({
    data: {
      recipientId,
      tokenHash: hashAgreementSignToken(raw),
      expiresAt,
    },
  });
  return raw;
}

export async function revokeRecipientSignTokens(recipientId: string) {
  await prisma.agreementSignToken.updateMany({
    where: { recipientId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeDocumentSignTokens(documentId: string) {
  const recipients = await prisma.agreementRecipient.findMany({
    where: { documentId },
    select: { id: true },
  });
  if (recipients.length === 0) return;
  await prisma.agreementSignToken.updateMany({
    where: { recipientId: { in: recipients.map((r) => r.id) }, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export type AgreementSignSession = {
  tokenRowId: string;
  recipient: {
    id: string;
    name: string;
    email: string;
    role: string;
    status: string;
    signOrder: number;
    signedAt: Date | null;
    declinedAt: Date | null;
    signedName: string | null;
    signatureMethod: string | null;
  };
  document: {
    id: string;
    title: string;
    status: string;
    agreementType: string;
    expiresAt: Date | null;
    sentAt: Date | null;
    completedAt: Date | null;
    ownerId: string;
    salonName: string;
  };
  bodyHtml: string;
  hasConsent: boolean;
  /** True when an earlier signOrder recipient has not signed yet. */
  waitingOnPriorSigners: boolean;
  priorSignerLabels: string[];
  /** All recipients for inline field stamping in the sign UI. */
  coSigners: Array<{
    role: string;
    status: string;
    signedName: string | null;
    signatureData: string | null;
    signedAt: Date | null;
  }>;
};

/** Resolve a raw signing token to an active session (not revoked/expired). */
export async function loadAgreementSignSession(rawToken: string): Promise<AgreementSignSession | null> {
  const token = String(rawToken || "").trim();
  if (!AGREEMENT_SIGN_TOKEN_RE.test(token)) return null;

  const row = await prisma.agreementSignToken.findUnique({
    where: { tokenHash: hashAgreementSignToken(token) },
    select: {
      id: true,
      expiresAt: true,
      revokedAt: true,
      recipient: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          status: true,
          signOrder: true,
          signedAt: true,
          declinedAt: true,
          signedName: true,
          signatureMethod: true,
          consents: { select: { id: true }, take: 1, orderBy: { acceptedAt: "desc" } },
          document: {
            select: {
              id: true,
              title: true,
              status: true,
              agreementType: true,
              expiresAt: true,
              sentAt: true,
              completedAt: true,
              ownerId: true,
              owner: { select: { salonName: true, name: true } },
              recipients: {
                select: {
                  id: true,
                  name: true,
                  role: true,
                  status: true,
                  signOrder: true,
                  signedName: true,
                  signatureData: true,
                  signedAt: true,
                },
              },
              versions: {
                orderBy: { version: "desc" },
                take: 1,
                select: { bodyHtml: true },
              },
            },
          },
        },
      },
    },
  });

  if (!row || row.revokedAt) return null;
  if (row.expiresAt.getTime() < Date.now()) return null;

  const doc = row.recipient.document;
  const bodyHtml = doc.versions[0]?.bodyHtml;
  if (!bodyHtml) return null;

  const myOrder = row.recipient.signOrder ?? 1;
  const priorUnsigned = doc.recipients.filter(
    (r) =>
      r.id !== row.recipient.id &&
      (r.signOrder ?? 1) < myOrder &&
      r.status !== "SIGNED" &&
      r.status !== "DECLINED",
  );

  return {
    tokenRowId: row.id,
    recipient: {
      id: row.recipient.id,
      name: row.recipient.name,
      email: row.recipient.email,
      role: row.recipient.role,
      status: row.recipient.status,
      signOrder: myOrder,
      signedAt: row.recipient.signedAt,
      declinedAt: row.recipient.declinedAt,
      signedName: row.recipient.signedName,
      signatureMethod: row.recipient.signatureMethod,
    },
    document: {
      id: doc.id,
      title: doc.title,
      status: doc.status,
      agreementType: doc.agreementType,
      expiresAt: doc.expiresAt,
      sentAt: doc.sentAt,
      completedAt: doc.completedAt,
      ownerId: doc.ownerId,
      salonName: doc.owner.salonName?.trim() || doc.owner.name?.trim() || "Salon",
    },
    bodyHtml,
    hasConsent: row.recipient.consents.length > 0,
    waitingOnPriorSigners: priorUnsigned.length > 0,
    priorSignerLabels: priorUnsigned.map((r) => r.name || r.role),
    coSigners: doc.recipients.map((r) => ({
      role: r.role,
      status: r.status,
      signedName: r.signedName,
      signatureData: r.signatureData,
      signedAt: r.signedAt,
    })),
  };
}

export async function touchAgreementSignToken(tokenRowId: string) {
  await prisma.agreementSignToken.update({
    where: { id: tokenRowId },
    data: { lastUsedAt: new Date() },
  });
}
