import { executeRetainedWorkspaceClosure, deliverWorkspaceClosureMail } from "@/lib/retained-workspace-closure-workflow";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { cancelWorkspaceSubscriptions } from "@/lib/workspace-subscription-cancellation";
import { getPlatformStripe } from "@/lib/stripe-server";
import { ownerInvoiceSubscriptionId } from "@/lib/owner-billing-lifecycle-policy";
import { sendEmail } from "@/lib/email";
import { buildWorkspaceClosureMail } from "@/lib/workspace-closure-mail";
import { closureRetentionDays, validateWorkspaceClosure, VOLUNTARY_CLOSURE_NOTE, VOLUNTARY_CLOSURE_REASON } from "@/lib/workspace-closure-policy";
import type { Prisma } from "@/generated/prisma/client";

export async function workspaceClosureRetentionDays() {
  const config = await prisma.systemConfig.findUnique({ where: { key: "platform.workspace_closure.retention_days" } });
  return closureRetentionDays(config?.value);
}

export async function requestWorkspaceClosure(userId: string, ownerId: string, input: {
  reason: string; feedback?: string; otherReason?: string; workspaceName: string; acknowledged: boolean;
}) {
  const retentionDays = await workspaceClosureRetentionDays();
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "SalonOwner" WHERE id = ${ownerId} FOR UPDATE`;
    const owner = await tx.salonOwner.findUniqueOrThrow({ where: { id: ownerId } });
    if (owner.userId !== userId) throw new Error("Only the primary workspace owner can close this workspace.");
    const error = validateWorkspaceClosure(input, owner.salonName || owner.name || "Workspace");
    if (error) throw new Error(error);
    if (await tx.workspaceClosureJob.findUnique({ where: { ownerId } })) throw new Error("Permanent deletion is already queued; retained closure is unavailable.");
    const existing = await tx.workspaceClosureRecord.findUnique({ where: { activeOwnerId: ownerId } });
    if (existing) return existing;
    if (owner.closureRequestedAt) throw new Error("This workspace already has a legacy closure policy. Contact support.");
    const now = new Date();
    const record = await tx.workspaceClosureRecord.create({ data: {
      ownerId, activeOwnerId: ownerId, requestedBy: userId, workspaceName: owner.salonName || owner.name || "Workspace",
      ownerName: owner.name, ownerEmail: owner.email, previousPlan: owner.selectedPlan,
      previousSubscriptionId: owner.stripeSubscriptionId, subscriptionStatus: owner.stripeSubscriptionStatus,
      reason: input.reason, feedback: input.feedback?.trim() || null, otherReason: input.reason === "other" ? input.otherReason?.trim() : null,
      retentionReviewAt: new Date(now.getTime() + retentionDays * 86400_000),
      feedbackExpiresAt: new Date(now.getTime() + 365 * 86400_000), profileExpiresAt: new Date(now.getTime() + 730 * 86400_000),
    } });
    await tx.salonOwner.update({ where: { id: ownerId }, data: {
      closureRequestedAt: now, closureReason: VOLUNTARY_CLOSURE_REASON, workspaceStanding: "SUSPENDED",
      workspaceStandingNote: VOLUNTARY_CLOSURE_NOTE + "Closure requested. Subscription cancellation is awaiting verification.",
      workspaceStandingSetAt: now, publicPageEnabled: false, outboundWebhookEnabled: false,
      waitlistPublicToken: null,
    } });
    // Do not disable shared users or delete memberships/content. Workspace gates
    // restrict all roles; the primary owner can sign in to billing and status.
    await tx.user.update({ where: { id: userId }, data: { sessionVersion: { increment: 1 } } });
    await tx.ownerBillingEvent.updateMany({ where: { subscription: { ownerId }, sentAt: null }, data: { notify: false } });
    await tx.ownerWorkspaceAuditLog.create({ data: { ownerId, actorUserId: userId, action: "workspace.closure_requested", targetType: "WorkspaceClosureRecord", targetId: record.id } });
    return record;
  });
}

export async function outstandingClosureBalances(ownerId: string) {
  const owner = await prisma.salonOwner.findUniqueOrThrow({ where: { id: ownerId }, select: { stripeCustomerIdPlatform: true, stripeSubscriptionId: true } });
  if (!owner.stripeCustomerIdPlatform) return [];
  const stripe = await getPlatformStripe({ timeout: 8_000, maxNetworkRetries: 0 });
  if (!stripe) throw new Error("Platform Stripe is required to verify final balances.");
  const ids = new Set((await prisma.ownerBillingSubscription.findMany({ where: { ownerId }, select: { providerSubscriptionId: true } })).map((row) => row.providerSubscriptionId));
  if (owner.stripeSubscriptionId) ids.add(owner.stripeSubscriptionId);
  for await (const sub of stripe.subscriptions.list({ customer: owner.stripeCustomerIdPlatform, status: "all", limit: 100 })) if (sub.metadata.ownerId === ownerId) ids.add(sub.id);
  const totals: Record<string, number> = {};
  for await (const invoice of stripe.invoices.list({ customer: owner.stripeCustomerIdPlatform, limit: 100 })) {
    const subId = ownerInvoiceSubscriptionId(invoice);
    if ((subId && ids.has(subId) || invoice.metadata?.ownerId === ownerId && invoice.metadata?.kind === "nxrent_owner_catchup") &&
      ["open", "uncollectible"].includes(invoice.status || "") && invoice.amount_remaining > 0) totals[invoice.currency] = (totals[invoice.currency] ?? 0) + invoice.amount_remaining;
  }
  return Object.entries(totals).map(([currency, amount]) => ({ currency, amount }));
}

/** Separate ordinary closure: provider cancellation is the only external mutation.
 * No storage, purge, snapshots, credentials or renter-provider deletion is called. */
export async function processWorkspaceClosure(id: string) {
  const token = randomUUID();
  const claim = await prisma.workspaceClosureRecord.updateMany({ where: { id, status: "closure_pending", OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }] },
    data: { leaseToken: token, leaseUntil: new Date(Date.now() + 600_000), attempts: { increment: 1 } } });
  if (!claim.count) return;
  const heartbeat = setInterval(() => { void prisma.workspaceClosureRecord.updateMany({ where: { id, leaseToken: token }, data: { leaseUntil: new Date(Date.now() + 600_000) } }).catch((error) => console.error("[workspace-closure-lease]", id, error)); }, 60_000);
  try {
    const record = await prisma.workspaceClosureRecord.findUniqueOrThrow({ where: { id } });
    await executeRetainedWorkspaceClosure({
      load: () => prisma.workspaceClosureRecord.findUniqueOrThrow({ where: { id } }),
      cancelAndVerify: () => cancelWorkspaceSubscriptions(record.ownerId),
      readBalances: () => outstandingClosureBalances(record.ownerId),
      complete: (balances) => prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "WorkspaceClosureRecord" WHERE id = ${id} FOR UPDATE`;
      const current = await tx.workspaceClosureRecord.findUniqueOrThrow({ where: { id } });
      if (current.leaseToken !== token || !current.leaseUntil || current.leaseUntil < new Date()) throw new Error("Closure lease expired.");
      const now = new Date();
      await tx.ownerBillingSubscription.updateMany({ where: { ownerId: record.ownerId, canceledAt: null }, data: { status: "canceled", providerStatus: "canceled", canceledAt: now } });
      await tx.salonOwner.update({ where: { id: record.ownerId }, data: {
        stripeSubscriptionStatus: "canceled", ownerSubscriptionNextChargeAt: null,
        workspaceStanding: "SUSPENDED", workspaceStandingNote: VOLUNTARY_CLOSURE_NOTE + "Closed. Data is retained; choose a new paid plan to reopen.",
      } });
      await tx.workspaceClosureRecord.update({ where: { id }, data: { status: "closed", subscriptionStatus: "canceled", billingVerifiedAt: now, closedAt: now,
        outstandingBalances: balances as Prisma.InputJsonValue, lastError: null } });
      await tx.ownerWorkspaceAuditLog.create({ data: { ownerId: record.ownerId, actorUserId: record.requestedBy, action: "workspace.closed", targetId: id } });
      }),
    });
  } catch (error) {
    await prisma.workspaceClosureRecord.updateMany({ where: { id, leaseToken: token }, data: { lastError: String(error).slice(0, 500), nextAttemptAt: new Date(Date.now() + 15 * 60_000) } });
  } finally {
    clearInterval(heartbeat);
    await prisma.workspaceClosureRecord.updateMany({ where: { id, leaseToken: token }, data: { leaseToken: null, leaseUntil: null } });
  }
}

async function flushWorkspaceClosureMail() {
  const rows = await prisma.workspaceClosureRecord.findMany({ where: { closedAt: { not: null }, nextMailAt: { lte: new Date() }, OR: [{ adminNotifiedAt: null }, { ownerNotifiedAt: null, status: { notIn: ["deletion_pending", "deleted"] } }] }, take: 50 });
  for (const row of rows) {
    const token = randomUUID();
    const claim = await prisma.workspaceClosureRecord.updateMany({ where: { id: row.id, OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }] }, data: { leaseToken: token, leaseUntil: new Date(Date.now() + 180_000), mailAttempts: { increment: 1 } } });
    if (!claim.count) continue;
    try {
      const current = await prisma.workspaceClosureRecord.findUniqueOrThrow({ where: { id: row.id } });
      const inbox = process.env.ADMIN_WORKSPACE_CLOSURE_EMAIL?.trim() || process.env.ADMIN_SUPPORT_INBOX_EMAIL?.trim();
      const origin = process.env.NEXT_PUBLIC_APP_URL || "https://nxrent.com";
      const template = buildWorkspaceClosureMail(current, origin);
      const failures = await deliverWorkspaceClosureMail({
        adminSent: !!current.adminNotifiedAt, ownerSent: !!current.ownerNotifiedAt || ["deletion_pending", "deleted"].includes(current.status),
        sendAdmin: async () => inbox ? sendEmail({ to: inbox, requireSmtp: true, ...template, type: "workspace_closure_admin", headers: { "Message-ID": `<workspace-closed-admin-${row.id}@nxrent.com>` } }) : { ok: false, error: "Configure ADMIN_WORKSPACE_CLOSURE_EMAIL or ADMIN_SUPPORT_INBOX_EMAIL." },
        sendOwner: async () => {
          if (!current.ownerEmail) return { ok: false, error: "Owner confirmation address is unavailable; review the retained record." };
          const text = `${current.status === "reactivated" ? "Historical closure confirmation (your workspace has since reopened). " : ""}Your workspace ${current.workspaceName} was closed on ${current.closedAt?.toISOString()}. Access ended at that time. Subscription cancellation has been verified. Existing invoices remain owed; no automatic refund was issued. Data is retained with review on ${current.retentionReviewAt.toISOString()}; this date does not automatically trigger deletion. Sign in to select a new paid subscription to reopen. Permanent deletion is a separate action. ${origin}/settings?tab=account&section=close`;
          return sendEmail({ to: current.ownerEmail, requireSmtp: true, subject: "Your NXRENT workspace is closed", text,
            html: `<p>${text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)}</p>`,
            type: "workspace_closure_owner", headers: { "Message-ID": `<workspace-closed-owner-${row.id}@nxrent.com>` } });
        },
        recordAdmin: async () => { await prisma.workspaceClosureRecord.update({ where: { id: row.id }, data: { adminNotifiedAt: new Date() } }); },
        recordOwner: async () => { await prisma.workspaceClosureRecord.update({ where: { id: row.id }, data: { ownerNotifiedAt: new Date() } }); },
      });
      await prisma.workspaceClosureRecord.update({ where: { id: row.id }, data: { mailError: failures.join("; ").slice(0, 500) || null, nextMailAt: new Date(Date.now() + Math.min(60, 5 * 2 ** Math.min(current.mailAttempts, 4)) * 60_000) } });
    } catch (error) {
      await prisma.workspaceClosureRecord.updateMany({ where: { id: row.id, leaseToken: token }, data: { mailError: String(error).slice(0, 500), nextMailAt: new Date(Date.now() + 15 * 60_000) } });
    } finally { await prisma.workspaceClosureRecord.updateMany({ where: { id: row.id, leaseToken: token }, data: { leaseToken: null, leaseUntil: null } }); }
  }
}

export async function runWorkspaceClosures() {
  const rows = await prisma.workspaceClosureRecord.findMany({ where: { status: "closure_pending", nextAttemptAt: { lte: new Date() } }, orderBy: { nextAttemptAt: "asc" }, take: 25 });
  for (const row of rows) await processWorkspaceClosure(row.id);
  await flushWorkspaceClosureMail();
  // No automatic workspace purge. Retention dates are review dates only.
  const now = new Date();
  const held = (await prisma.workspaceClosureJob.findMany({ where: { legalHold: true }, select: { ownerId: true } })).map((job) => job.ownerId);
  const expired = await prisma.workspaceClosureRecord.findMany({ where: { legalHold: false, ownerId: { notIn: held }, OR: [
    { feedbackExpiresAt: { lte: now }, OR: [{ feedback: { not: null } }, { otherReason: { not: null } }] },
    { profileExpiresAt: { lte: now }, adminNotifiedAt: { not: null }, ownerNotifiedAt: { not: null }, OR: [{ ownerEmail: { not: null } }, { ownerName: { not: null } }, { requestedBy: { not: null } }] },
  ] }, orderBy: { createdAt: "asc" }, take: 100, select: { id: true, ownerId: true } });
  for (const record of expired) await prisma.$transaction(async (tx) => {
    // Recheck both hold mechanisms under locks. A financial/deletion hold must
    // protect the corresponding feedback record even if set in Former Customers.
    await tx.$queryRaw`SELECT id FROM "WorkspaceClosureJob" WHERE "ownerId" = ${record.ownerId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "WorkspaceClosureRecord" WHERE id = ${record.id} FOR UPDATE`;
    const [current, deletion] = await Promise.all([tx.workspaceClosureRecord.findUniqueOrThrow({ where: { id: record.id } }), tx.workspaceClosureJob.findUnique({ where: { ownerId: record.ownerId } })]);
    if (current.legalHold || deletion?.legalHold || current.leaseUntil && current.leaseUntil > now || deletion?.leaseUntil && deletion.leaseUntil > now) return;
    await tx.workspaceClosureRecord.update({ where: { id: record.id }, data: {
      ...(current.feedbackExpiresAt <= now ? { feedback: null, otherReason: null } : {}),
      ...(current.profileExpiresAt <= now && current.adminNotifiedAt && current.ownerNotifiedAt ? { workspaceName: "Closed workspace", ownerName: null, ownerEmail: null, requestedBy: null, mailError: null } : {}),
    } });
  });
  return { checked: rows.length };
}
