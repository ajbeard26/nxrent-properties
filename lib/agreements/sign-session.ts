import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseLeaseSignedName } from "@/lib/lease-esign";
import { InputValidationError } from "@/lib/api-input";
import {
  AGREEMENT_ESIGN_DISCLOSURE_BODY,
  AGREEMENT_ESIGN_DISCLOSURE_KEY,
  AGREEMENT_ESIGN_DISCLOSURE_TITLE,
} from "@/lib/agreements/consent";
import { recordAgreementAudit, requestUserAgent } from "@/lib/agreements/audit";
import { syncAgreementDocumentStatus } from "@/lib/agreements/complete";
import { notifyAgreementLifecycle } from "@/lib/agreements/lifecycle-notify";
import { inviteNewlyEligibleSigners } from "@/lib/agreements/notify-next";
import { sanitizeAgreementHtml } from "@/lib/agreements/sanitize-html";
import { renderAgreementFieldsForViewer } from "@/lib/agreements/sign-fields";
import { agreementStatusLabel, agreementTypeLabel } from "@/lib/agreements/status";
import {
  loadAgreementSignSession,
  revokeRecipientSignTokens,
  touchAgreementSignToken,
  hashAgreementIp,
} from "@/lib/agreements/tokens";
import { clientIpFromRequest } from "@/lib/client-ip";
import { isRateLimited } from "@/lib/rate-limit";

const OPEN_DOC_STATUSES = new Set(["AWAITING", "PARTIAL"]);

export function signSessionDto(session: NonNullable<Awaited<ReturnType<typeof loadAgreementSignSession>>>) {
  const terminalRecipient = session.recipient.status === "SIGNED" || session.recipient.status === "DECLINED";
  const canSign =
    OPEN_DOC_STATUSES.has(session.document.status) &&
    !terminalRecipient &&
    session.recipient.status !== "DECLINED" &&
    !session.waitingOnPriorSigners;

  const cleanHtml = sanitizeAgreementHtml(session.bodyHtml);
  const bodyHtml = renderAgreementFieldsForViewer(cleanHtml, {
    currentRole: session.recipient.role,
    signers: session.coSigners,
    highlightCurrent: canSign,
  });

  return {
    recipient: {
      id: session.recipient.id,
      name: session.recipient.name,
      email: session.recipient.email,
      role: session.recipient.role,
      status: session.recipient.status,
      signOrder: session.recipient.signOrder,
      signedAt: session.recipient.signedAt?.toISOString() ?? null,
      declinedAt: session.recipient.declinedAt?.toISOString() ?? null,
      signedName: session.recipient.signedName,
      hasConsent: session.hasConsent,
    },
    document: {
      id: session.document.id,
      title: session.document.title,
      status: session.document.status,
      statusLabel: agreementStatusLabel(session.document.status),
      agreementType: session.document.agreementType,
      agreementTypeLabel: agreementTypeLabel(session.document.agreementType),
      salonName: session.document.salonName,
      expiresAt: session.document.expiresAt?.toISOString() ?? null,
      completedAt: session.document.completedAt?.toISOString() ?? null,
    },
    bodyHtml,
    disclosure: {
      key: AGREEMENT_ESIGN_DISCLOSURE_KEY,
      title: AGREEMENT_ESIGN_DISCLOSURE_TITLE,
      body: AGREEMENT_ESIGN_DISCLOSURE_BODY,
    },
    canSign,
    needsConsent: canSign && !session.hasConsent,
    waitingOnPriorSigners: session.waitingOnPriorSigners,
    priorSignerLabels: session.priorSignerLabels,
  };
}

export async function gateSignTokenRequest(req: Request, rawToken: string) {
  const ip = clientIpFromRequest(req);
  if (await isRateLimited(`agreement-sign:ip:${ip}`, 60, 60 * 60 * 1000)) {
    return { error: NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429 }) };
  }
  if (await isRateLimited(`agreement-sign:tok:${hashAgreementIp(rawToken) || "x"}`, 40, 60 * 60 * 1000)) {
    return { error: NextResponse.json({ error: "Too many requests for this link." }, { status: 429 }) };
  }

  const session = await loadAgreementSignSession(rawToken);
  if (!session) {
    return { error: NextResponse.json({ error: "This signing link is invalid or has expired." }, { status: 404 }) };
  }

  await touchAgreementSignToken(session.tokenRowId);
  return { session, ip, userAgent: requestUserAgent(req) };
}

export async function markAgreementViewed(session: NonNullable<Awaited<ReturnType<typeof loadAgreementSignSession>>>, ip: string, userAgent: string | null) {
  if (
    OPEN_DOC_STATUSES.has(session.document.status) &&
    session.recipient.status === "PENDING"
  ) {
    await prisma.agreementRecipient.update({
      where: { id: session.recipient.id },
      data: { status: "VIEWED" },
    });
    await prisma.agreementDocument.update({
      where: { id: session.document.id },
      data: { lastActivityAt: new Date() },
    });
    await recordAgreementAudit({
      documentId: session.document.id,
      eventType: "VIEWED",
      actorLabel: session.recipient.name,
      recipientId: session.recipient.id,
      ip,
      userAgent,
    });
    session.recipient.status = "VIEWED";
  }
}

export async function acceptAgreementConsent(
  session: NonNullable<Awaited<ReturnType<typeof loadAgreementSignSession>>>,
  ip: string,
  userAgent: string | null,
) {
  if (!OPEN_DOC_STATUSES.has(session.document.status)) {
    return { ok: false as const, error: "This agreement is no longer open for signatures.", status: 409 as const };
  }
  if (session.recipient.status === "SIGNED" || session.recipient.status === "DECLINED") {
    return { ok: false as const, error: "This recipient has already finished signing.", status: 409 as const };
  }

  if (!session.hasConsent) {
    await prisma.agreementConsent.create({
      data: {
        recipientId: session.recipient.id,
        disclosureKey: AGREEMENT_ESIGN_DISCLOSURE_KEY,
        ipHash: hashAgreementIp(ip),
        userAgent,
      },
    });
  }

  await prisma.agreementRecipient.update({
    where: { id: session.recipient.id },
    data: { status: "CONSENTED" },
  });
  await prisma.agreementDocument.update({
    where: { id: session.document.id },
    data: { lastActivityAt: new Date() },
  });
  await recordAgreementAudit({
    documentId: session.document.id,
    eventType: "CONSENT_ACCEPTED",
    actorLabel: session.recipient.name,
    recipientId: session.recipient.id,
    metadata: { disclosureKey: AGREEMENT_ESIGN_DISCLOSURE_KEY },
    ip,
    userAgent,
  });

  return { ok: true as const };
}

export async function declineAgreementSignature(
  session: NonNullable<Awaited<ReturnType<typeof loadAgreementSignSession>>>,
  reason: string | null,
  ip: string,
  userAgent: string | null,
) {
  if (!OPEN_DOC_STATUSES.has(session.document.status)) {
    return { ok: false as const, error: "This agreement is no longer open.", status: 409 as const };
  }
  if (session.recipient.status === "SIGNED") {
    return { ok: false as const, error: "Already signed.", status: 409 as const };
  }

  const now = new Date();
  await prisma.agreementRecipient.update({
    where: { id: session.recipient.id },
    data: { status: "DECLINED", declinedAt: now },
  });
  await revokeRecipientSignTokens(session.recipient.id);
  await recordAgreementAudit({
    documentId: session.document.id,
    eventType: "DECLINED",
    actorLabel: session.recipient.name,
    recipientId: session.recipient.id,
    metadata: reason ? { reason: reason.slice(0, 300) } : undefined,
    ip,
    userAgent,
  });
  const status = await syncAgreementDocumentStatus(session.document.id);
  await notifyAgreementLifecycle({
    documentId: session.document.id,
    kind: "declined",
    actorRecipientId: session.recipient.id,
    actorLabel: session.recipient.name,
    reason,
  }).catch(() => {});
  return { ok: true as const, status };
}

export async function applyAgreementSignature(
  session: NonNullable<Awaited<ReturnType<typeof loadAgreementSignSession>>>,
  body: { signedName?: unknown; signatureData?: unknown; signatureMethod?: unknown },
  ip: string,
  userAgent: string | null,
) {
  if (!OPEN_DOC_STATUSES.has(session.document.status)) {
    return { ok: false as const, error: "This agreement is no longer open for signatures.", status: 409 as const };
  }
  if (session.recipient.status === "SIGNED") {
    return { ok: false as const, error: "Already signed.", status: 409 as const };
  }
  if (session.recipient.status === "DECLINED") {
    return { ok: false as const, error: "This invitation was declined.", status: 409 as const };
  }
  if (!session.hasConsent && session.recipient.status !== "CONSENTED") {
    return {
      ok: false as const,
      error: "Accept the electronic signature disclosure before signing.",
      status: 400 as const,
    };
  }
  if (session.waitingOnPriorSigners) {
    const who = session.priorSignerLabels.join(", ") || "another party";
    return {
      ok: false as const,
      error: `Waiting for ${who} to sign first.`,
      status: 409 as const,
    };
  }

  let signedName: string;
  try {
    signedName = parseLeaseSignedName(body.signedName);
  } catch (e) {
    const msg = e instanceof InputValidationError ? e.message : "Legal name is required.";
    return { ok: false as const, error: msg, status: 400 as const };
  }

  const methodRaw = String(body.signatureMethod ?? "draw").trim().toLowerCase();
  const signatureMethod = methodRaw === "type" || methodRaw === "upload" ? methodRaw : "draw";
  const signatureData =
    typeof body.signatureData === "string" && body.signatureData.startsWith("data:image/")
      ? body.signatureData.slice(0, 400_000)
      : null;

  if (signatureMethod === "draw" && !signatureData) {
    return { ok: false as const, error: "Draw your signature before continuing.", status: 400 as const };
  }

  // Ensure consent row exists if they skipped the separate consent call (UI may batch).
  if (!session.hasConsent) {
    await prisma.agreementConsent.create({
      data: {
        recipientId: session.recipient.id,
        disclosureKey: AGREEMENT_ESIGN_DISCLOSURE_KEY,
        ipHash: hashAgreementIp(ip),
        userAgent,
      },
    });
    await recordAgreementAudit({
      documentId: session.document.id,
      eventType: "CONSENT_ACCEPTED",
      actorLabel: session.recipient.name,
      recipientId: session.recipient.id,
      metadata: { disclosureKey: AGREEMENT_ESIGN_DISCLOSURE_KEY, bundled: true },
      ip,
      userAgent,
    });
  }

  const now = new Date();
  await prisma.agreementRecipient.update({
    where: { id: session.recipient.id },
    data: {
      status: "SIGNED",
      signedAt: now,
      signedName,
      signatureMethod,
      signatureData,
    },
  });
  await revokeRecipientSignTokens(session.recipient.id);
  await recordAgreementAudit({
    documentId: session.document.id,
    eventType: "SIGNED",
    actorLabel: signedName,
    recipientId: session.recipient.id,
    metadata: { signatureMethod },
    ip,
    userAgent,
  });

  const status = await syncAgreementDocumentStatus(session.document.id);
  if (status === "AWAITING" || status === "PARTIAL") {
    await inviteNewlyEligibleSigners(session.document.id).catch(() => {});
    await notifyAgreementLifecycle({
      documentId: session.document.id,
      kind: "party_signed",
      actorRecipientId: session.recipient.id,
      actorLabel: signedName,
    }).catch(() => {});
  }
  // completed → notifyAgreementLifecycle fired inside syncAgreementDocumentStatus
  return { ok: true as const, status, signedAt: now.toISOString() };
}
