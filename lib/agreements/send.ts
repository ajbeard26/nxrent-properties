import { prisma } from "@/lib/prisma";
import {
  agreementMonthlySendLimit,
  getSignPlusConfig,
} from "@/lib/agreements/feature";
import { applyMergeTags, missingRequiredMergeTags } from "@/lib/agreements/merge-tags";
import { resolveAgreementMergeContext } from "@/lib/agreements/resolve-context";
import { sanitizeAgreementHtml, agreementContentHash } from "@/lib/agreements/sanitize-html";
import { recordAgreementAudit } from "@/lib/agreements/audit";
import {
  AGREEMENT_SIGN_TOKEN_TTL_MS,
  issueAgreementSignToken,
  revokeDocumentSignTokens,
} from "@/lib/agreements/tokens";
import { deliverAgreementInvite } from "@/lib/agreements/invite-channels";
import {
  parseAgreementSigningOrder,
  signOrdersForMode,
  type AgreementSigningOrder,
} from "@/lib/agreements/signing-order";
import {
  ensureAgreementFieldIds,
  signFieldCreatesFromHtml,
  syncAgreementSignFieldsForVersion,
} from "@/lib/agreements/sign-fields";
import { notifyAgreementLifecycle } from "@/lib/agreements/lifecycle-notify";
import { appHref } from "@/lib/site-urls";

type SendAgreementResult =
  | {
      ok: true;
      documentId: string;
      status: string;
      invites: Array<{ email: string; delivered: boolean; smsDelivered?: boolean }>;
    }
  | { ok: false; error: string; code?: string; status: number };

function utcYearMonth(d = new Date()) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export async function sendAgreementForSignature(opts: {
  documentId: string;
  ownerId: string;
  actorUserId?: string | null;
  actorLabel?: string | null;
  includeOwnerCountersign?: boolean;
  expiresInDays?: number;
  signingOrder?: AgreementSigningOrder | string;
}): Promise<SendAgreementResult> {
  const includeOwner = opts.includeOwnerCountersign !== false;
  const expiresInDays = Math.min(90, Math.max(1, Math.floor(opts.expiresInDays ?? 14)));
  const signingOrder = parseAgreementSigningOrder(opts.signingOrder);
  const orders = signOrdersForMode(includeOwner ? signingOrder : "parallel");

  const owner = await prisma.salonOwner.findUnique({
    where: { id: opts.ownerId },
    select: {
      id: true,
      email: true,
      name: true,
      salonName: true,
      selectedPlan: true,
      signPlusActive: true,
      leaseLandlordDisplayName: true,
      userId: true,
    },
  });
  if (!owner) return { ok: false, error: "Owner not found.", status: 404 };

  const doc = await prisma.agreementDocument.findFirst({
    where: { id: opts.documentId, ownerId: owner.id },
    select: {
      id: true,
      title: true,
      status: true,
      tenantId: true,
      propertyLeaseId: true,
      suiteId: true,
      locationId: true,
      expiresAt: true,
      versions: {
        orderBy: { version: "desc" },
        take: 1,
        select: { id: true, version: true, bodyHtml: true, contentHash: true },
      },
      recipients: { select: { id: true } },
      tenant: { select: { id: true, name: true, email: true } },
      propertyLease: {
        select: {
          id: true,
          tenants: {
            orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
            select: {
              isPrimary: true,
              tenant: { select: { id: true, name: true, email: true } },
            },
          },
        },
      },
    },
  });
  if (!doc) return { ok: false, error: "Agreement not found.", status: 404 };
  if (doc.status !== "DRAFT") {
    return { ok: false, error: "Only draft agreements can be sent for signature.", code: "NOT_DRAFT", status: 409 };
  }
  if (!doc.versions[0]) {
    return { ok: false, error: "Agreement has no content to send.", status: 400 };
  }

  const propertySigner =
    doc.propertyLease?.tenants.find((t) => t.isPrimary)?.tenant ||
    doc.propertyLease?.tenants[0]?.tenant ||
    null;
  const salonSigner = doc.tenantId && doc.tenant?.email?.trim() ? doc.tenant : null;
  const signerName = (propertySigner?.name || salonSigner?.name || "").trim() || "Tenant";
  const signerEmail = (propertySigner?.email || salonSigner?.email || "").trim().toLowerCase();
  if (!signerEmail) {
    return {
      ok: false,
      error: doc.propertyLeaseId
        ? "Attach a lease tenant with an email before sending for signature."
        : "Link a renter with an email before sending for signature.",
      code: "RENTER_REQUIRED",
      status: 400,
    };
  }

  const mergeCtx = await resolveAgreementMergeContext({
    ownerId: owner.id,
    tenantId: doc.tenantId,
    suiteId: doc.suiteId,
    locationId: doc.locationId,
    propertyLeaseId: doc.propertyLeaseId,
  });
  const missing = missingRequiredMergeTags(doc.versions[0].bodyHtml, mergeCtx);
  if (missing.length > 0) {
    return {
      ok: false,
      error: `Fill missing fields before sending: ${missing.join(", ")}.`,
      code: "MERGE_INCOMPLETE",
      status: 400,
    };
  }

  const signPlusConfig = await getSignPlusConfig();
  const monthlyLimit = agreementMonthlySendLimit(
    owner.selectedPlan,
    owner.signPlusActive,
    signPlusConfig.extraMonthlySends,
  );
  const yearMonth = utcYearMonth();
  const usage = await prisma.agreementSignatureUsage.findUnique({
    where: { ownerId_yearMonth: { ownerId: owner.id, yearMonth } },
    select: { sentCount: true },
  });
  if ((usage?.sentCount ?? 0) >= monthlyLimit) {
    return {
      ok: false,
      error: `Monthly signature send limit reached (${monthlyLimit}). Upgrade plan or enable Sign+.`,
      code: "SEND_LIMIT",
      status: 402,
    };
  }

  const frozenHtml = ensureAgreementFieldIds(
    sanitizeAgreementHtml(applyMergeTags(doc.versions[0].bodyHtml, mergeCtx)),
  );
  const hash = agreementContentHash(frozenHtml);
  const latest = doc.versions[0];
  let versionId = latest.id;
  if (latest.contentHash !== hash || latest.bodyHtml !== frozenHtml) {
    const fieldCreates = signFieldCreatesFromHtml(frozenHtml, includeOwner);
    const created = await prisma.agreementDocumentVersion.create({
      data: {
        documentId: doc.id,
        version: latest.version + 1,
        bodyHtml: frozenHtml,
        contentHash: hash,
        signFields: {
          create: fieldCreates.map((c) => ({
            recipientRole: c.recipientRole,
            fieldType: c.fieldType,
            label: c.label,
            required: c.required,
            layout: "layout" in c ? c.layout : undefined,
          })),
        },
      },
      select: { id: true },
    });
    versionId = created.id;
    await recordAgreementAudit({
      documentId: doc.id,
      eventType: "VERSIONED",
      actorLabel: opts.actorLabel || owner.name || owner.salonName || "Owner",
      actorUserId: opts.actorUserId,
      metadata: { version: latest.version + 1, reason: "freeze_on_send", versionId },
    });
  } else {
    await syncAgreementSignFieldsForVersion({
      versionId,
      bodyHtml: frozenHtml,
      includeOwner,
    });
  }

  // Replace any leftover draft recipients/tokens.
  if (doc.recipients.length > 0) {
    await revokeDocumentSignTokens(doc.id);
    await prisma.agreementRecipient.deleteMany({ where: { documentId: doc.id } });
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + expiresInDays * 24 * 60 * 60 * 1000);
  const tokenExpiresAt = new Date(
    Math.min(expiresAt.getTime(), now.getTime() + AGREEMENT_SIGN_TOKEN_TTL_MS),
  );

  const ownerDisplay =
    owner.leaseLandlordDisplayName?.trim() || owner.name?.trim() || owner.salonName?.trim() || "Owner";
  const salonName = owner.salonName?.trim() || owner.name?.trim() || "Salon";

  const renterRecipient = await prisma.agreementRecipient.create({
    data: {
      documentId: doc.id,
      // Salon Tenant FK only — property tenants sign via name/email on the recipient row.
      tenantId: salonSigner?.id ?? null,
      role: "RENTER",
      status: "PENDING",
      signOrder: orders.renter,
      name: signerName,
      email: signerEmail,
    },
  });

  const recipients: Array<{ id: string; name: string; email: string; role: string }> = [
    {
      id: renterRecipient.id,
      name: renterRecipient.name,
      email: renterRecipient.email,
      role: renterRecipient.role,
    },
  ];

  if (includeOwner && owner.email.trim()) {
    const ownerRecipient = await prisma.agreementRecipient.create({
      data: {
        documentId: doc.id,
        userId: owner.userId,
        role: "OWNER",
        status: "PENDING",
        signOrder: orders.owner,
        name: ownerDisplay,
        email: owner.email.trim().toLowerCase(),
      },
    });
    recipients.push({
      id: ownerRecipient.id,
      name: ownerRecipient.name,
      email: ownerRecipient.email,
      role: ownerRecipient.role,
    });
  }

  await prisma.agreementDocument.update({
    where: { id: doc.id },
    data: {
      status: "AWAITING",
      sentAt: now,
      expiresAt,
      lastActivityAt: now,
      issuedSnapshot: mergeCtx,
      contentHash: hash,
    },
  });

  await prisma.agreementSignatureUsage.upsert({
    where: { ownerId_yearMonth: { ownerId: owner.id, yearMonth } },
    create: { ownerId: owner.id, yearMonth, sentCount: 1 },
    update: { sentCount: { increment: 1 } },
  });

  await recordAgreementAudit({
    documentId: doc.id,
    eventType: "SENT",
    actorLabel: opts.actorLabel || ownerDisplay,
    actorUserId: opts.actorUserId,
    metadata: {
      recipientCount: recipients.length,
      expiresAt: expiresAt.toISOString(),
      includeOwnerCountersign: includeOwner,
      signingOrder: includeOwner ? signingOrder : "parallel",
      propertyLeaseId: doc.propertyLeaseId,
    },
  });

  const invites: Array<{ email: string; delivered: boolean; smsDelivered?: boolean }> = [];
  // Sequential modes: only issue tokens + notify recipients who may sign now (order 1).
  const notifyNow = recipients.filter((r) => {
    if (!includeOwner || signingOrder === "parallel") return true;
    const order = r.role === "OWNER" ? orders.owner : orders.renter;
    return order === 1;
  });

  for (const recipient of notifyNow) {
    const rawToken = await issueAgreementSignToken(recipient.id, tokenExpiresAt);
    const signUrl = appHref(`/sign/${encodeURIComponent(rawToken)}`);
    const delivered = await deliverAgreementInvite({
      ownerId: owner.id,
      documentId: doc.id,
      recipientId: recipient.id,
      recipientName: recipient.name,
      recipientEmail: recipient.email,
      recipientRole: recipient.role,
      tenantId: recipient.role === "RENTER" ? salonSigner?.id ?? null : null,
      salonName,
      documentTitle: doc.title,
      signUrl,
      expiresAt,
    });
    invites.push({
      email: recipient.email,
      delivered: delivered.emailDelivered,
      smsDelivered: delivered.smsDelivered,
    });
  }

  return { ok: true, documentId: doc.id, status: "AWAITING", invites };
}

export async function cancelAgreementDocument(opts: {
  documentId: string;
  ownerId: string;
  actorUserId?: string | null;
  actorLabel?: string | null;
  reason?: string | null;
}): Promise<SendAgreementResult> {
  const doc = await prisma.agreementDocument.findFirst({
    where: { id: opts.documentId, ownerId: opts.ownerId },
    select: { id: true, status: true },
  });
  if (!doc) return { ok: false, error: "Agreement not found.", status: 404 };
  if (!["AWAITING", "PARTIAL"].includes(doc.status)) {
    return { ok: false, error: "Only pending agreements can be canceled.", code: "NOT_OPEN", status: 409 };
  }

  const now = new Date();
  await prisma.agreementDocument.update({
    where: { id: doc.id },
    data: { status: "CANCELED", canceledAt: now, lastActivityAt: now },
  });
  await revokeDocumentSignTokens(doc.id);
  await recordAgreementAudit({
    documentId: doc.id,
    eventType: "CANCELED",
    actorLabel: opts.actorLabel || "Owner",
    actorUserId: opts.actorUserId,
    metadata: opts.reason ? { reason: opts.reason.slice(0, 300) } : undefined,
  });

  await notifyAgreementLifecycle({
    documentId: doc.id,
    kind: "canceled",
    actorLabel: opts.actorLabel || "Owner",
    reason: opts.reason,
  }).catch(() => {});

  return { ok: true, documentId: doc.id, status: "CANCELED", invites: [] };
}
