import "server-only";
import { sendEmail } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { appHref } from "@/lib/site-urls";
import {
  paymentRecoveryStages,
  recoveryNextAtAfterStage,
  type PaymentRecoveryReason,
} from "@/lib/payment-recovery-schedule";

/** Schedule first recovery touch for a newly failed payment (idempotent if already scheduled). */
export async function scheduleFailedPaymentRecovery(
  paymentId: string,
  from = new Date(),
  reason: PaymentRecoveryReason = "FAILED",
) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    select: { id: true, recordStatus: true, recoveryNextAt: true, recoveryResolvedAt: true, recoveryLastSentAt: true },
  });
  if (!payment || payment.recordStatus !== "FAILED" || payment.recoveryResolvedAt) return;
  if (payment.recoveryNextAt || payment.recoveryLastSentAt) return;
  await prisma.payment.update({
    where: { id: payment.id },
    data: { recoveryReason: reason, recoveryStage: 0, recoveryNextAt: recoveryNextAtAfterStage(0, from, reason) },
  });
}

/** Clear open recovery rows when the invoice is paid (or a sibling payment succeeds). */
export async function resolveFailedPaymentRecoveryForInvoice(invoiceId: string | null | undefined, now = new Date()) {
  const id = invoiceId?.trim();
  if (!id) return 0;
  const result = await prisma.payment.updateMany({
    where: {
      invoiceId: id,
      recordStatus: "FAILED",
      recoveryResolvedAt: null,
    },
    data: { recoveryResolvedAt: now, recoveryNextAt: null },
  });
  return result.count;
}

export async function processFailedPaymentRecovery(now = new Date()) {
  // Bootstrap: brand-new failures with no schedule yet get a first wait window.
  const unscheduled = await prisma.payment.findMany({
    where: {
      recordStatus: "FAILED",
      recoveryResolvedAt: null,
      recoveryNextAt: null,
      recoveryLastSentAt: null,
      tenant: { location: { owner: { failedPaymentRecoveryEnabled: true, closureRequestedAt: null } } },
    },
    select: { id: true, createdAt: true, recoveryReason: true },
    take: 100,
  });
  for (const row of unscheduled) {
    await prisma.payment.update({
      where: { id: row.id },
      data: {
        recoveryStage: 0,
        recoveryNextAt: recoveryNextAtAfterStage(
          0,
          row.createdAt,
          row.recoveryReason === "ABANDONED" ? "ABANDONED" : "FAILED",
        ),
      },
    });
  }

  const payments = await prisma.payment.findMany({
    where: {
      recordStatus: "FAILED",
      recoveryResolvedAt: null,
      recoveryNextAt: { lte: now },
      tenant: { location: { owner: { failedPaymentRecoveryEnabled: true, closureRequestedAt: null } } },
    },
    select: {
      id: true,
      amount: true,
      recoveryStage: true,
      recoveryReason: true,
      invoiceId: true,
      invoice: { select: { status: true } },
      tenant: {
        select: {
          name: true,
          email: true,
          location: {
            select: {
              ownerId: true,
              name: true,
              owner: { select: { salonName: true, name: true } },
            },
          },
        },
      },
    },
    orderBy: { createdAt: "asc" },
    take: 100,
  });

  let sent = 0;
  let resolved = 0;
  let failed = 0;
  const scheduled = unscheduled.length;

  // A renter can have several failed provider attempts for one invoice. Recovery
  // belongs to the invoice, so send once and advance every sibling attempt together.
  const paymentGroups = new Map<string, typeof payments>();
  for (const payment of payments) {
    const key = payment.invoiceId ? `invoice:${payment.invoiceId}` : `payment:${payment.id}`;
    const group = paymentGroups.get(key);
    if (group) group.push(payment);
    else paymentGroups.set(key, [payment]);
  }

  for (const group of paymentGroups.values()) {
    const payment = group.reduce((current, candidate) =>
      candidate.recoveryStage > current.recoveryStage ? candidate : current,
    );
    const paymentIds = group.map((candidate) => candidate.id);

    const reason: PaymentRecoveryReason = payment.recoveryReason === "ABANDONED" ? "ABANDONED" : "FAILED";
    const stages = paymentRecoveryStages(reason);
    if (payment.invoice?.status === "PAID" || payment.recoveryStage >= stages.length) {
      const result = await prisma.payment.updateMany({
        where: { id: { in: paymentIds } },
        data: { recoveryResolvedAt: now, recoveryNextAt: null },
      });
      resolved += result.count;
      continue;
    }
    if (!payment.tenant.email) {
      failed += 1;
      continue;
    }

    const stage =
      stages[payment.recoveryStage] ?? stages[stages.length - 1];
    const salonName =
      payment.tenant.location.owner.salonName?.trim() ||
      payment.tenant.location.owner.name?.trim() ||
      payment.tenant.location.name;
    const recoveryType = `${reason === "ABANDONED" ? "abandoned_checkout" : "failed_payment_recovery"}_${payment.recoveryStage + 1}`;

    // Lease every due attempt before sending. This prevents overlapping cron runs
    // from claiming different payment rows for the same invoice.
    const claimUntil = new Date(now.getTime() + 15 * 60_000);
    const claim = await prisma.payment.updateMany({
      where: {
        id: { in: paymentIds },
        recordStatus: "FAILED",
        recoveryResolvedAt: null,
        recoveryNextAt: { lte: now },
      },
      data: { recoveryNextAt: claimUntil },
    });
    if (claim.count === 0) continue;

    const alreadySent = payment.invoiceId
      ? await prisma.emailLog.findFirst({
          where: {
            relatedInvoiceId: payment.invoiceId,
            type: recoveryType,
            status: "sent",
          },
          select: { id: true },
        })
      : null;

    const nextStage = payment.recoveryStage + 1;
    const exhausted = nextStage >= stages.length;
    const nextRecoveryAt = exhausted ? null : recoveryNextAtAfterStage(nextStage, now, reason);

    if (alreadySent) {
      await prisma.payment.updateMany({
        where: { id: { in: paymentIds }, recordStatus: "FAILED", recoveryResolvedAt: null },
        data: {
          recoveryStage: nextStage,
          recoveryLastSentAt: now,
          recoveryNextAt: nextRecoveryAt,
          recoveryResolvedAt: exhausted ? now : null,
        },
      });
      continue;
    }

    const payUrl = appHref(
      `/portal/payments${payment.invoiceId ? `?invoice=${encodeURIComponent(payment.invoiceId)}&pay=1` : ""}`,
    );
    const result = await sendEmail({
      to: payment.tenant.email,
      subject: stage.subject,
      text: `${payment.tenant.name}, your $${payment.amount.toFixed(2)} ${reason === "ABANDONED" ? "checkout with" : "payment to"} ${salonName} ${reason === "ABANDONED" ? "was not finished" : "did not complete"}. ${stage.copy} ${payUrl}`,
      html: `<p>Hi ${payment.tenant.name},</p><p>Your <strong>$${payment.amount.toFixed(2)}</strong> ${reason === "ABANDONED" ? "checkout with" : "payment to"} ${salonName} ${reason === "ABANDONED" ? "was not finished" : "did not complete"}.</p><p>${stage.copy}</p><p><a href="${payUrl}">Review payment</a></p>`,
      type: recoveryType,
      ownerId: payment.tenant.location.ownerId,
      relatedInvoiceId: payment.invoiceId,
    });
    if (!result.ok) {
      await prisma.payment.updateMany({
        where: { id: { in: paymentIds }, recordStatus: "FAILED", recoveryResolvedAt: null },
        data: { recoveryNextAt: new Date(now.getTime() + 15 * 60_000) },
      });
      failed += 1;
      continue;
    }

    await prisma.payment.updateMany({
      where: { id: { in: paymentIds }, recordStatus: "FAILED", recoveryResolvedAt: null },
      data: {
        recoveryStage: nextStage,
        recoveryLastSentAt: now,
        recoveryNextAt: nextRecoveryAt,
        recoveryResolvedAt: exhausted ? now : null,
      },
    });
    sent += 1;
  }

  return { checked: payments.length, sent, resolved, failed, scheduled };
}
