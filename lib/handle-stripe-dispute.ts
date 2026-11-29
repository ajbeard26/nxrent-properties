import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { createInAppNotificationAndPush } from "@/lib/notify-user-mobile";
import { recordOwnerWorkspaceAudit } from "@/lib/owner-workspace-audit";
import {
  formatDisputeReason,
  isClosedDisputeStatus,
  isOpenDisputeStatus,
} from "@/lib/invoice-dispute";
import { formatSalonMoney } from "@/lib/workspace-locale";

/** Stripe charge.dispute.* — flag invoice and notify workspace owner. */
export async function handleStripeDisputeEvent(dispute: Stripe.Dispute): Promise<void> {
  const paymentIntentId =
    typeof dispute.payment_intent === "string"
      ? dispute.payment_intent
      : dispute.payment_intent?.id ?? null;
  if (!paymentIntentId) return;

  const payment = await prisma.payment.findFirst({
    where: { stripePaymentIntentId: paymentIntentId },
    select: {
      id: true,
      invoiceId: true,
      amount: true,
      tenant: {
        select: {
          id: true,
          name: true,
          location: {
            select: {
              ownerId: true,
              owner: { select: { userId: true, currency: true } },
            },
          },
        },
      },
    },
  });

  if (!payment?.invoiceId || !payment.tenant.location.owner.userId) return;

  const ownerId = payment.tenant.location.ownerId;
  const ownerUserId = payment.tenant.location.owner.userId;
  const currency = payment.tenant.location.owner.currency;

  const invoice = await prisma.invoice.findUnique({
    where: { id: payment.invoiceId },
    select: {
      id: true,
      note: true,
      amount: true,
      disputeOpenedAt: true,
      disputeEvidenceChecklist: true,
    },
  });
  if (!invoice) return;

  const dueBy =
    dispute.evidence_details?.due_by != null
      ? new Date(dispute.evidence_details.due_by * 1000)
      : null;
  const disputeAmount =
    typeof dispute.amount === "number" ? Math.round((dispute.amount / 100) * 100) / 100 : null;
  const status = dispute.status;
  const closed = isClosedDisputeStatus(status);
  const openedAt = invoice.disputeOpenedAt ?? new Date();

  const dueLabel = dueBy ? dueBy.toLocaleDateString() : "Stripe deadline";
  const disputeLine = `[Dispute ${status}] ${dispute.reason ?? "chargeback"} — respond by ${dueLabel}`;
  const nextNote = invoice.note?.trim()
    ? `${invoice.note.trim()}\n${disputeLine}`
    : disputeLine;

  await prisma.invoice.update({
    where: { id: invoice.id },
    data: {
      note: nextNote.slice(0, 4000),
      disputeId: dispute.id,
      disputeStatus: status.slice(0, 40),
      disputeReason: (dispute.reason ?? null)?.slice(0, 80) ?? null,
      disputeAmount,
      disputeDueBy: dueBy,
      disputeOpenedAt: openedAt,
      disputeClosedAt: closed ? new Date() : null,
    },
  });

  const money = formatSalonMoney(disputeAmount ?? invoice.amount, currency);
  const title = closed
    ? `Payment dispute ${status.replaceAll("_", " ")}`
    : isOpenDisputeStatus(status)
      ? "Payment dispute needs response"
      : "Payment dispute updated";
  const body = closed
    ? `${payment.tenant.name} — ${money}. ${formatDisputeReason(dispute.reason)}.`
    : `${payment.tenant.name} — ${money}. Respond by ${dueLabel}.`;

  await createInAppNotificationAndPush(ownerUserId, {
    title,
    body,
    href: `/invoices/disputes?invoice=${encodeURIComponent(invoice.id)}`,
    invoiceId: invoice.id,
    tenantId: payment.tenant.id,
    kind: "stripe_dispute",
    eventType: "payment.received",
  });

  await recordOwnerWorkspaceAudit(prisma, {
    ownerId,
    actorUserId: ownerUserId,
    action: "invoice.stripe_dispute",
    targetType: "invoice",
    targetId: invoice.id,
    meta: {
      disputeId: dispute.id,
      status: dispute.status,
      reason: dispute.reason,
      dueBy: dueBy?.toISOString() ?? null,
    },
  });
}
