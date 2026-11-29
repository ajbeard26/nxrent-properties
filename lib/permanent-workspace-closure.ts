import { outstandingClosureBalances } from "@/lib/workspace-closure-service";
import { randomUUID } from "node:crypto";
import Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { cancelWorkspaceSubscriptions } from "@/lib/workspace-subscription-cancellation";
import { verifiedCustomerEligibility } from "@/lib/customer-eligibility";
import { retainUntil, FORMER_CUSTOMER_RETENTION_DAYS, FINANCIAL_RETENTION_DAYS, CLOSURE_FEEDBACK_RETENTION_DAYS } from "@/lib/customer-eligibility-policy";
import { buildClosureFileManifest, deleteClosureFiles, type ClosureFile } from "@/lib/owner-closure-files";
import { decryptPaymentSecret } from "@/lib/payment-secret-crypto-core";
import { ownerDirectStripeWebhookUrl } from "@/lib/owner-direct-stripe-webhook";
import { SQUARE_DISCONNECT_CLEAR, STRIPE_DISCONNECT_CLEAR } from "@/lib/owner-provider-disconnect";
import { revokeSquareAccessToken } from "@/lib/square-token-refresh";
import { sendEmail } from "@/lib/email";
import { invalidateWorkspaceDomainCache } from "@/lib/workspace-domain";
import type { Prisma } from "@/generated/prisma/client";

import { executePermanentClosureWorkflow } from "@/lib/workspace-closure-workflow";

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;
type Tx = Prisma.TransactionClient;

/** Confirmation/authentication happen in the route; primary ownership is rechecked
 * under a row lock. A duplicate click returns the same durable job. */
export async function requestPermanentWorkspaceClosure(userId: string, ownerId: string, reason: string, feedback: string | null, otherReason: string | null = null) {
  const eligibility = await verifiedCustomerEligibility(userId);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "SalonOwner" WHERE id = ${ownerId} FOR UPDATE`;
    const owner = await tx.salonOwner.findUniqueOrThrow({ where: { id: ownerId } });
    if (owner.userId !== userId) throw new Error("Only the primary owner can permanently close this workspace");
    const existing = await tx.workspaceClosureJob.findUnique({ where: { ownerId } });
    if (existing) return existing;
    const retainedClosure = await tx.workspaceClosureRecord.findUnique({ where: { activeOwnerId: ownerId } });
    if (owner.closureRequestedAt && !(owner.closureReason === "VOLUNTARY_OWNER_REQUESTED" && retainedClosure?.status === "closed")) throw new Error("An existing closure must finish cancellation before permanent deletion can be requested.");
    if (retainedClosure) await tx.workspaceClosureRecord.update({ where: { id: retainedClosure.id }, data: { status: "deletion_pending" } });
    const now = new Date();
    if (!retainedClosure) await tx.workspaceClosureRecord.create({ data: {
      ownerId, activeOwnerId: ownerId, requestedBy: userId, workspaceName: owner.salonName || owner.name || "Workspace",
      ownerName: owner.name, ownerEmail: owner.email, previousPlan: owner.selectedPlan,
      previousSubscriptionId: owner.stripeSubscriptionId, subscriptionStatus: owner.stripeSubscriptionStatus,
      reason, feedback, otherReason, status: "deletion_pending", retentionReviewAt: now,
      feedbackExpiresAt: retainUntil(now, CLOSURE_FEEDBACK_RETENTION_DAYS), profileExpiresAt: retainUntil(now, FORMER_CUSTOMER_RETENTION_DAYS),
    } });
    const members = await tx.ownerTeamMember.findMany({ where: { ownerId }, select: { userId: true } });
    const former = await tx.formerCustomer.create({ data: {
      previousWorkspaceId: ownerId, eligibilityId: eligibility.id, authUserId: userId,
      name: owner.name, email: owner.email, phone: owner.signupPhone || owner.ownerSmsPhone,
      originalSignupAt: owner.createdAt, closedAt: now, previousPlan: owner.selectedPlan,
      retainedUntil: retainUntil(now, FORMER_CUSTOMER_RETENTION_DAYS),
    } });
    await tx.customerEligibility.update({ where: { id: eligibility.id }, data: {
      providerCustomerId: owner.stripeCustomerIdPlatform,
      expiresAt: retainUntil(now, FORMER_CUSTOMER_RETENTION_DAYS),
    } });
    const job = await tx.workspaceClosureJob.create({ data: {
      ownerId, authUserId: userId, formerCustomerId: former.id, reason, feedback,
      revokedMemberUserIds: members.map((m) => m.userId),
      feedbackExpiresAt: retainUntil(now, CLOSURE_FEEDBACK_RETENTION_DAYS),
      legalHold: retainedClosure?.legalHold ?? false, legalHoldReason: retainedClosure?.legalHold ? "Hold carried from retained closure" : null,
    } });
    await tx.salonOwner.update({ where: { id: ownerId }, data: {
      closureRequestedAt: now, closureReason: "PERMANENT_OWNER_REQUESTED", workspaceStanding: "SUSPENDED",
      workspaceStandingNote: "Permanent workspace closure requested. Content deletion is pending verified provider cancellation.",
      workspaceStandingSetAt: now, publicPageEnabled: false, publicPageSlug: null,
      waitlistPublicToken: null, outboundWebhookEnabled: false,
    } });
    // Invalidate this owner's sessions; shared staff/renter identities are never disabled.
    await tx.user.update({ where: { id: userId }, data: { sessionVersion: { increment: 1 } } });
    await tx.ownerTeamMember.deleteMany({ where: { ownerId } });
    await tx.ownerTeamInvite.deleteMany({ where: { ownerId } });
    await tx.ownerBillingEvent.updateMany({ where: { subscription: { ownerId }, sentAt: null }, data: { notify: false } });
    await tx.ownerWorkspaceAuditLog.create({ data: { ownerId, actorUserId: userId, action: "workspace.permanent_closure_requested", targetId: job.id } });
    return job;
  });
}

async function archiveRequiredRecords(tx: Tx, ownerId: string) {
  const until = retainUntil(new Date(), FINANCIAL_RETENTION_DAYS);
  const owner = await tx.salonOwner.findUniqueOrThrow({ where: { id: ownerId }, select: { currency: true } });
  const invoices = await tx.invoice.findMany({ where: { tenant: { location: { ownerId } } }, select: {
    id: true, amount: true, status: true, dueDate: true, paidAt: true, rentSubtotal: true,
    taxRate: true, taxAmount: true, taxLabel: true, disputeId: true, disputeStatus: true,
    disputeAmount: true, disputeOpenedAt: true, disputeClosedAt: true, createdAt: true,
  } });
  const payments = await tx.payment.findMany({ where: { tenant: { location: { ownerId } } }, select: {
    id: true, invoiceId: true, amount: true, method: true, recordStatus: true, receiptCode: true,
    stripePaymentIntentId: true, squarePaymentId: true, squareOrderId: true, settledAt: true, createdAt: true,
  } });
  const audits = await tx.ownerWorkspaceAuditLog.findMany({ where: { ownerId }, select: { id: true, action: true, targetType: true, targetId: true, createdAt: true } });
  const redemptions = await tx.billingRedemption.findMany({ where: { ownerId }, select: { id: true, amountApplied: true, monthsRedeemed: true, createdAt: true } });
  for (const [kind, rows] of [["invoice", invoices], ["payment", payments], ["audit", audits], ["billing_credit", redemptions]] as const) {
    for (const row of rows) await tx.retainedWorkspaceRecord.upsert({
      where: { previousWorkspaceId_kind_referenceId: { previousWorkspaceId: ownerId, kind, referenceId: row.id } }, update: {},
      create: { previousWorkspaceId: ownerId, kind, referenceId: row.id, data: JSON.parse(JSON.stringify({ ...row, currency: owner.currency })), retainedUntil: until },
    });
  }
}

/** Catalog-derived dependency list is checked against the audited classifications.
 * Unknown future tables stop deletion pending review. Financial roots remain on
 * a sanitized, inaccessible anchor. */
async function workspaceForeignKeys(tx: Tx) {
  const keys = await tx.$queryRaw<{ table_name: string; column_name: string }[]>`
    SELECT DISTINCT kcu.table_name, kcu.column_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name AND tc.constraint_schema = kcu.constraint_schema
    JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name AND ccu.constraint_schema = tc.constraint_schema
    WHERE tc.constraint_type = 'FOREIGN KEY' AND ccu.table_name = 'SalonOwner'
      AND tc.constraint_schema = current_schema()`;
  if (!["Location", "OwnerDocument", "Notification", "OwnerBillingSubscription", "NxrentPlanPayment"].every((name) => keys.some((key) => key.table_name === name))) throw new Error("Workspace schema inspection is incomplete; deletion is blocked");
  return keys;
}
const FINANCIAL_ROOTS = new Set(["OwnerBillingSubscription", "NxrentPlanPayment", "AdminOwnerDispute"]);
const AUDITED_CONTENT_ROOTS = new Set(["OwnerWorkspaceAuditLog", "SandboxFunnelEvent", "SmsUsageMonth", "WorkspaceDomainMapping", "OwnerTeamMember", "OwnerTeamInvite", "OwnerCustomRole", "LateFeePolicy", "Location", "SuitePublicPhoto", "ComplianceSpecialtyRule", "ComplianceJurisdictionProfile", "DocumentUploadRequest", "TenantLocationTransfer", "Message", "MessageThreadState", "RentPaymentPlan", "WorkOrder", "Referral", "BillingRedemption", "SupportTicket", "AiSupportConversation", "WaitlistEntry", "EmailLog", "SmsLog", "OwnerDocument", "SalonPublicPageDailyStat", "OwnerEmailTemplateConfig", "AgreementTemplate", "AgreementDocument", "AgreementSignatureUsage", "Notification"]);

async function verifyLegacyNotificationOwnership(tx: Tx, ownerId: string, eraseUnshared = false) {
  const closure = await tx.workspaceClosureJob.findUniqueOrThrow({ where: { ownerId } });
  const primary = await tx.salonOwner.findUniqueOrThrow({ where: { id: ownerId }, select: { userId: true } });
  const renterUsers = await tx.tenant.findMany({ where: { location: { ownerId }, userId: { not: null } }, select: { userId: true } });
  const users = [...closure.revokedMemberUserIds, ...(primary.userId ? [primary.userId] : []), ...renterUsers.flatMap((t) => t.userId ? [t.userId] : [])];
  for (const userId of users) {
    const shared = await tx.user.count({ where: { id: userId, OR: [{ salonOwner: { id: { not: ownerId } } }, { ownerTeamMemberships: { some: { ownerId: { not: ownerId } } } }, { tenant: { location: { ownerId: { not: ownerId } } } }] } });
    if (!shared && eraseUnshared) await tx.notification.deleteMany({ where: { userId, ownerId: null } });
    else if (shared && await tx.notification.count({ where: { userId, ownerId: null } })) throw new Error("Legacy unscoped notifications for a shared identity require ownership classification before permanent deletion");
  }
}

async function deleteWorkspaceContent(tx: Tx, ownerId: string) {
  const dependencies = await workspaceForeignKeys(tx);
  for (const fk of dependencies) if (!FINANCIAL_ROOTS.has(fk.table_name) && !AUDITED_CONTENT_ROOTS.has(fk.table_name)) throw new Error(`Unaudited workspace dependency requires retention review: ${fk.table_name}`);
  await verifyLegacyNotificationOwnership(tx, ownerId, true);
  const renterUsers = await tx.tenant.findMany({ where: { location: { ownerId }, userId: { not: null } }, select: { userId: true } });
  await tx.salonOwner.update({ where: { id: ownerId }, data: { defaultMapLocationId: null } });
  // Preserve another workspace's earned referral accounting.
  await tx.referral.updateMany({ where: { referredOwnerId: ownerId, referrerOwnerId: { not: ownerId } }, data: { referredOwnerId: null, inviteeEmail: "closed@retired.nxrent.invalid" } });
  await tx.referral.deleteMany({ where: { referrerOwnerId: ownerId } });
  for (const fk of dependencies) {
    if (FINANCIAL_ROOTS.has(fk.table_name) || fk.table_name === "Referral") continue;
    await tx.$executeRawUnsafe(`DELETE FROM ${quote(fk.table_name)} WHERE ${quote(fk.column_name)} = $1`, ownerId);
  }
  await tx.salonOwnerSnapshot.deleteMany({ where: { ownerId } });
  await tx.ownerBillingCheckout.deleteMany({ where: { ownerId } });
  // Delete only orphaned renter logins. A shared owner/team identity is preserved.
  await tx.user.deleteMany({ where: { id: { in: renterUsers.flatMap((t) => t.userId ? [t.userId] : []) }, role: "TENANT", salonOwner: { is: null }, tenant: { is: null }, ownerTeamMemberships: { none: {} } } });
  // Reset every scalar configuration/credential column. This anchor keeps only
  // historical financial identifiers; it can never resolve as a live workspace.
  const columns = await tx.$queryRaw<{ column_name: string }[]>`SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'SalonOwner'`;
  const keep = new Set(["id", "email", "createdAt", "updatedAt", "closureRequestedAt", "closureReason", "workspaceStanding", "workspaceStandingNote", "workspaceStandingSetAt", "stripeCustomerIdPlatform", "stripeSubscriptionId", "stripeSubscriptionStatus", "saasBillingTermsAcceptedAt", "saasBillingTermsVersion"]);
  const reset = columns.filter((c) => !keep.has(c.column_name)).map((c) => `${quote(c.column_name)} = DEFAULT`);
  await tx.$executeRawUnsafe(`UPDATE "SalonOwner" SET ${reset.join(", ")}, "email" = $1, "stripeSubscriptionStatus" = 'canceled', "workspaceStanding" = 'SUSPENDED', "updatedAt" = CURRENT_TIMESTAMP WHERE "id" = $2`, `closed+${ownerId}@retired.nxrent.invalid`, ownerId);
  for (const fk of dependencies) {
    if (FINANCIAL_ROOTS.has(fk.table_name) || fk.table_name === "Referral") continue;
    const rows = await tx.$queryRawUnsafe<{ count: bigint }[]>(`SELECT count(*) AS count FROM ${quote(fk.table_name)} WHERE ${quote(fk.column_name)} = $1`, ownerId);
    if (Number(rows[0]?.count)) throw new Error(`Workspace content verification failed: ${fk.table_name}`);
  }
}

async function cancelClosureSubscriptions(ownerId: string) {
  await cancelWorkspaceSubscriptions(ownerId);
  const balances = await outstandingClosureBalances(ownerId);
  await prisma.$transaction(async (tx) => {
    await tx.ownerBillingSubscription.updateMany({ where: { ownerId }, data: { status: "canceled", providerStatus: "canceled", canceledAt: new Date(), currentOwnerId: null } });
    await tx.salonOwner.update({ where: { id: ownerId }, data: { stripeSubscriptionStatus: "canceled", ownerSubscriptionNextChargeAt: null } });
    await tx.workspaceClosureJob.update({ where: { ownerId }, data: { cancellationConfirmedAt: new Date(), status: "queued" } });
    await tx.workspaceClosureRecord.updateMany({ where: { activeOwnerId: ownerId, billingVerifiedAt: null }, data: { billingVerifiedAt: new Date(), closedAt: new Date(), subscriptionStatus: "canceled", outstandingBalances: balances as Prisma.InputJsonValue } });
  });
}

async function revokeWorkspaceCredentials(ownerId: string) {
  const owner = await prisma.salonOwner.findUniqueOrThrow({ where: { id: ownerId } });
  if (owner.squareViaOAuthConnect && owner.squareAccessToken) {
    const token = decryptPaymentSecret(owner.squareAccessToken);
    const otherConnections = await prisma.salonOwner.findMany({ where: { id: { not: ownerId }, squareApplicationId: owner.squareApplicationId, squareAccessToken: { not: null } }, select: { squareAccessToken: true } });
    const shared = otherConnections.some((connection) => decryptPaymentSecret(connection.squareAccessToken) === token);
    // Never terminate another workspace's seller authorization. Shared tokens
    // remain available only through that other legitimate connection.
    if (!shared) await revokeSquareAccessToken({ accessToken: token, applicationId: owner.squareApplicationId, strict: true, onlyAccessToken: true });
  }
  const secret = decryptPaymentSecret(owner.stripeSecretKey);
  if (secret) {
    const stripe = new Stripe(secret, { timeout: 8_000, maxNetworkRetries: 0 });
    for await (const endpoint of stripe.webhookEndpoints.list({ limit: 100 })) {
      if (endpoint.url === ownerDirectStripeWebhookUrl(ownerId)) await stripe.webhookEndpoints.del(endpoint.id);
    }
  }
  await prisma.$transaction(async (tx) => {
    await tx.salonOwner.update({ where: { id: ownerId }, data: { ...SQUARE_DISCONNECT_CLEAR, ...STRIPE_DISCONNECT_CLEAR, outboundWebhookSecret: null, outboundWebhookUrl: null, outboundWebhookEnabled: false } });
    await tx.ownerTeamInvite.deleteMany({ where: { ownerId } });
    await tx.ownerTeamMember.deleteMany({ where: { ownerId } });
    await tx.workspaceDomainMapping.deleteMany({ where: { salonOwnerId: ownerId } });
    await tx.workspaceClosureJob.update({ where: { ownerId }, data: { credentialsRevokedAt: new Date() } });
  });
  invalidateWorkspaceDomainCache();
}

async function processPermanentClosureJob(id: string) {
  const token = randomUUID();
  const claim = await prisma.workspaceClosureJob.updateMany({ where: { id, completedAt: null,
    OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }] }, data: { leaseToken: token, leaseUntil: new Date(Date.now() + 600_000), attempts: { increment: 1 } } });
  if (!claim.count) return;
  const heartbeat = setInterval(() => { void prisma.workspaceClosureJob.updateMany({ where: { id, leaseToken: token }, data: { leaseUntil: new Date(Date.now() + 600_000) } }).catch((error) => console.error("[closure-lease]", id, error)); }, 60_000);
  try {
    const job = await prisma.workspaceClosureJob.findUniqueOrThrow({ where: { id } });
    let files = job.manifest as ClosureFile[];
    await executePermanentClosureWorkflow({
      load: () => prisma.workspaceClosureJob.findUniqueOrThrow({ where: { id } }),
      cancel: () => cancelClosureSubscriptions(job.ownerId),
      needsLegalHold: async () => await prisma.adminOwnerDispute.count({ where: { ownerId: job.ownerId, closedAt: null } }) > 0,
      markHeld: async () => { await prisma.workspaceClosureJob.update({ where: { id }, data: { status: "held", legalHold: true, legalHoldReason: job.legalHoldReason || "Open dispute requires legal-hold review", nextAttemptAt: retainUntil(new Date(), 1) } }); },
      hasPendingPayments: async () => await prisma.payment.count({ where: { tenant: { location: { ownerId: job.ownerId } }, recordStatus: "PENDING" } }) > 0,
      revoke: () => revokeWorkspaceCredentials(job.ownerId),
      archiveAndRecordManifest: async () => {
        const tickets = await prisma.supportTicket.findMany({ where: { OR: [{ ownerId: job.ownerId }, { tenant: { location: { ownerId: job.ownerId } } }] }, select: { id: true } });
        const attachments = await prisma.messageAttachment.findMany({ where: { message: { ownerId: job.ownerId } }, select: { id: true } });
        const manifest = await buildClosureFileManifest(job.ownerId, tickets.map((t) => t.id), attachments.map((a) => a.id));
        files = [...new Map([...files, ...manifest].map((f) => [f.root + "/" + f.relative, f])).values()];
        await prisma.$transaction(async (tx) => {
          for (const fk of await workspaceForeignKeys(tx)) if (!FINANCIAL_ROOTS.has(fk.table_name) && !AUDITED_CONTENT_ROOTS.has(fk.table_name)) throw new Error("Unaudited workspace dependency requires retention review: " + fk.table_name);
          await verifyLegacyNotificationOwnership(tx, job.ownerId);
          await archiveRequiredRecords(tx, job.ownerId);
          await tx.workspaceClosureJob.update({ where: { id }, data: { financialArchivedAt: new Date(), manifest: files as unknown as Prisma.InputJsonValue, status: "deleting" } });
        }, { timeout: 60_000 });
      },
      deleteFiles: () => deleteClosureFiles(files),
      deleteContentAndVerify: () => prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "WorkspaceClosureJob" WHERE id = ${id} FOR UPDATE`;
        const locked = await tx.workspaceClosureJob.findUniqueOrThrow({ where: { id } });
        if (locked.legalHold || locked.leaseToken !== token || !locked.leaseUntil || locked.leaseUntil < new Date()) throw new Error("Deletion was held or its lease expired");
        await deleteWorkspaceContent(tx, job.ownerId);
        // Verify storage again after database removal and before completion.
        await deleteClosureFiles(files);
        await tx.workspaceClosureRecord.updateMany({ where: { activeOwnerId: job.ownerId }, data: { status: "deleted" } });
        await tx.workspaceClosureJob.update({ where: { id }, data: { filesDeletedAt: new Date(), contentDeletedAt: new Date(), verifiedAt: new Date(), completedAt: new Date(), status: "completed", lastError: null, manifest: [], revokedMemberUserIds: [] } });
      }, { timeout: 60_000 }),
    });
  } catch (error) {
    await prisma.workspaceClosureJob.updateMany({ where: { id, leaseToken: token }, data: { status: "failed", lastError: String(error).slice(0, 500), nextAttemptAt: new Date(Date.now() + 15 * 60_000) } });
  } finally {
    clearInterval(heartbeat);
    await prisma.workspaceClosureJob.updateMany({ where: { id, leaseToken: token }, data: { leaseToken: null, leaseUntil: null } });
  }
}

/** Fast cancellation attempt at confirmation. Destructive content work remains
 * queued, giving in-flight uploads time to finish before manifest verification. */
export async function beginPermanentClosure(id: string) {
  const token = randomUUID();
  const claimed = await prisma.workspaceClosureJob.updateMany({ where: { id, cancellationConfirmedAt: null, OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }] }, data: { leaseToken: token, leaseUntil: new Date(Date.now() + 600_000) } });
  if (!claimed.count) return;
  try {
    const job = await prisma.workspaceClosureJob.findUniqueOrThrow({ where: { id } });
    await cancelClosureSubscriptions(job.ownerId);
    await prisma.workspaceClosureJob.update({ where: { id }, data: { nextAttemptAt: new Date(Date.now() + 5 * 60_000) } });
  } catch (error) {
    await prisma.workspaceClosureJob.update({ where: { id }, data: { lastError: String(error).slice(0, 500), status: "cancel_pending", nextAttemptAt: new Date(Date.now() + 5 * 60_000) } });
  } finally { await prisma.workspaceClosureJob.updateMany({ where: { id, leaseToken: token }, data: { leaseToken: null, leaseUntil: null } }); }
}

async function flushPermanentClosureMail() {
  const jobs = await prisma.workspaceClosureJob.findMany({ where: { OR: [{ adminNotifiedAt: null }, { completedAt: { not: null }, ownerNotifiedAt: null }] }, take: 50 });
  for (const job of jobs) {
    const token = randomUUID();
    const claim = await prisma.workspaceClosureJob.updateMany({ where: { id: job.id, OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }] }, data: { leaseToken: token, leaseUntil: new Date(Date.now() + 180_000) } });
    if (!claim.count) continue;
    try {
    const former = job.formerCustomerId ? await prisma.formerCustomer.findUnique({ where: { id: job.formerCustomerId } }) : null;
    const closureRecord = await prisma.workspaceClosureRecord.findUnique({ where: { activeOwnerId: job.ownerId } });
    if (closureRecord?.adminNotifiedAt && !job.adminNotifiedAt) await prisma.workspaceClosureJob.update({ where: { id: job.id }, data: { adminNotifiedAt: closureRecord.adminNotifiedAt } });
    if (!closureRecord && !job.adminNotifiedAt && (process.env.ADMIN_WORKSPACE_CLOSURE_EMAIL?.trim() || process.env.ADMIN_SUPPORT_INBOX_EMAIL?.trim())) {
      const result = await sendEmail({ to: process.env.ADMIN_WORKSPACE_CLOSURE_EMAIL?.trim() || process.env.ADMIN_SUPPORT_INBOX_EMAIL?.trim() || "", requireSmtp: true,
        subject: "NXRENT workspace departure", text: `Workspace ${job.ownerId}\nReason: ${job.reason}\nFeedback: ${job.feedback ?? "None"}\nDeletion: ${job.status}`, html: `<p>A workspace departure was recorded.</p><p>Reason: ${job.reason.replace(/[&<>"']/g, " ")}</p><p>Feedback: ${(job.feedback ?? "None").replace(/[&<>"']/g, " ")}</p><p>Review deletion status in Admin → Customers → Former Customers.</p>`, type: "permanent_closure_admin", headers: { "Message-ID": `<closure-admin-${job.id}@nxrent.com>` } });
      if (result.ok) await prisma.workspaceClosureJob.update({ where: { id: job.id }, data: { adminNotifiedAt: new Date() } });
    }
    if (job.completedAt && !job.ownerNotifiedAt && former?.email) {
      const result = await sendEmail({ to: former.email, requireSmtp: true, subject: "Your NXRENT workspace has been permanently closed",
        text: "Your workspace content and uploaded files have been deleted. Required financial and audit records are retained separately under our retention policy. Your authentication identity is preserved. If you return, you will create a new workspace and subscription; deleted content cannot be restored.",
        html: "<p>Your workspace content and uploaded files have been deleted. Required financial and audit records are retained separately. Deleted content cannot be restored.</p>", type: "permanent_closure_complete", headers: { "Message-ID": `<closure-complete-${job.id}@nxrent.com>` } });
      if (result.ok) await prisma.$transaction(async (tx) => {
        await tx.workspaceClosureJob.update({ where: { id: job.id }, data: { ownerNotifiedAt: new Date() } });
        await tx.workspaceClosureRecord.updateMany({ where: { activeOwnerId: job.ownerId }, data: { ownerNotifiedAt: new Date() } });
      });
    }
    } finally { await prisma.workspaceClosureJob.updateMany({ where: { id: job.id, leaseToken: token }, data: { leaseToken: null, leaseUntil: null } }); }
  }
}

async function prunePermanentClosureRetention() {
  const now = new Date();
  const held = (await prisma.workspaceClosureJob.findMany({ where: { legalHold: true }, select: { ownerId: true } })).map((j) => j.ownerId);
  await prisma.workspaceClosureJob.updateMany({ where: { legalHold: false, feedbackExpiresAt: { lte: now } }, data: { feedback: null, reason: "feedback_retention_expired" } });
  const expired = await prisma.formerCustomer.findMany({ where: { retainedUntil: { lte: now }, previousWorkspaceId: { notIn: held } }, take: 100 });
  for (const profile of expired) await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "WorkspaceClosureJob" WHERE "ownerId" = ${profile.previousWorkspaceId} FOR UPDATE`;
    const job = await tx.workspaceClosureJob.findUnique({ where: { ownerId: profile.previousWorkspaceId } });
    if (job?.legalHold || job?.leaseUntil && job.leaseUntil > now) return;
    await tx.formerCustomer.delete({ where: { id: profile.id } });
    await tx.workspaceClosureJob.updateMany({ where: { formerCustomerId: profile.id, completedAt: { not: null } }, data: { formerCustomerId: null, authUserId: null, lastError: null } });
    await tx.foundingOfferBlock.deleteMany({ where: { ownerId: profile.previousWorkspaceId, reason: { in: ["workspace_closed", "inactive_cleanup", "account_purged"] } } });
  });
  const eligibility = await prisma.customerEligibility.findMany({ where: { expiresAt: { lte: now } }, take: 100 });
  for (const record of eligibility) {
    if (await prisma.formerCustomer.count({ where: { eligibilityId: record.id } })) continue;
    await prisma.customerEligibility.delete({ where: { id: record.id } });
  }
  const financial = await prisma.workspaceClosureJob.findMany({ where: { completedAt: { lt: retainUntil(now, -FINANCIAL_RETENTION_DAYS) }, legalHold: false }, take: 100 });
  for (const job of financial) await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "WorkspaceClosureJob" WHERE id = ${job.id} FOR UPDATE`;
    const locked = await tx.workspaceClosureJob.findUniqueOrThrow({ where: { id: job.id } });
    if (locked.legalHold || locked.leaseUntil && locked.leaseUntil > now) return;
    if (await tx.adminOwnerDispute.count({ where: { ownerId: job.ownerId, closedAt: null } })) {
      await tx.workspaceClosureJob.update({ where: { id: job.id }, data: { legalHold: true, legalHoldReason: "Unresolved financial dispute discovered before retention expiry" } });
      return;
    }
    if (await tx.nxrentPlanPayment.count({ where: { ownerId: job.ownerId, paidAt: { gt: retainUntil(now, -FINANCIAL_RETENTION_DAYS) } } })) return;
    if (await tx.retainedWorkspaceRecord.count({ where: { previousWorkspaceId: job.ownerId, retainedUntil: { gt: now } } })) return;
    await tx.retainedWorkspaceRecord.deleteMany({ where: { previousWorkspaceId: job.ownerId, retainedUntil: { lte: now } } });
    const subs = (await tx.ownerBillingSubscription.findMany({ where: { ownerId: job.ownerId }, select: { id: true } })).map((s) => s.id);
    await tx.ownerBillingEvent.deleteMany({ where: { subscriptionId: { in: subs } } });
    await tx.ownerBillingInvoice.deleteMany({ where: { subscriptionId: { in: subs } } });
    await tx.ownerBillingSubscription.deleteMany({ where: { ownerId: job.ownerId } });
    await tx.nxrentPlanPayment.deleteMany({ where: { ownerId: job.ownerId } });
    await tx.adminOwnerDispute.deleteMany({ where: { ownerId: job.ownerId } });
    await tx.salonOwner.updateMany({ where: { id: job.ownerId, userId: null, closureReason: "PERMANENT_OWNER_REQUESTED" }, data: { stripeCustomerIdPlatform: null, stripeSubscriptionId: null, saasBillingTermsAcceptedAt: null, saasBillingTermsVersion: null } });
  });
}

export async function runPermanentWorkspaceClosures() {
  const rows = await prisma.workspaceClosureJob.findMany({ where: { completedAt: null, nextAttemptAt: { lte: new Date() } }, orderBy: { nextAttemptAt: "asc" }, take: 25 });
  for (const job of rows) await processPermanentClosureJob(job.id);
  await flushPermanentClosureMail();
  await prunePermanentClosureRetention();
  return { checked: rows.length };
}
