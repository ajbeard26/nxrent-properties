import "server-only";

import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { sendOwnerSubscriptionPaymentReceiptEmail, getSmtpConfig } from "@/lib/email";
import { isDemoEmail } from "@/lib/demo-sandbox";
import { resolveOwnerNextSubscriptionCharge } from "@/lib/owner-subscription-next-charge";

function planLabelFromEnum(plan: string | null | undefined): string {
  const p = String(plan || "GROWTH").toUpperCase();
  if (p === "SOLO") return "Starter";
  if (p === "SCALE") return "Scale";
  return "Growth";
}

function receiptSubjectKey(stripeInvoiceId: string): string {
  return `[NXRENT#${stripeInvoiceId}]`;
}

async function receiptAlreadySent(ownerId: string, stripeInvoiceId: string): Promise<boolean> {
  const key = receiptSubjectKey(stripeInvoiceId);
  const row = await prisma.emailLog.findFirst({
    where: {
      ownerId,
      type: "owner_subscription_receipt",
      status: "sent",
      subject: { contains: key },
    },
    select: { id: true },
  });
  return Boolean(row);
}

/** Send NXRENT plan payment receipt after Stripe subscription invoice is paid. */
export async function sendOwnerSubscriptionReceiptFromStripeInvoice(
  invoice: Stripe.Invoice,
  owner: {
    id: string;
    email: string | null;
    name: string | null;
    salonName: string | null;
    selectedPlan: string | null;
    createdAt: Date;
    ownerSubscriptionNextChargeAt: Date | null;
  },
): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const stripeInvoiceId = typeof invoice.id === "string" ? invoice.id : "";
  if (!stripeInvoiceId) return { ok: false, error: "Missing invoice id" };

  if (await receiptAlreadySent(owner.id, stripeInvoiceId)) {
    return { ok: true, skipped: true };
  }

  const smtp = await getSmtpConfig();
  const to = owner.email?.trim();
  if (!smtp.enabled || !to || isDemoEmail(to)) {
    return { ok: false, error: "SMTP disabled or no recipient" };
  }

  const paidCents =
    typeof invoice.amount_paid === "number"
      ? invoice.amount_paid
      : typeof invoice.total === "number"
        ? invoice.total
        : 0;
  if (paidCents <= 0) {
    return { ok: true, skipped: true };
  }

  const paidAt =
    typeof invoice.status_transitions?.paid_at === "number"
      ? new Date(invoice.status_transitions.paid_at * 1000)
      : new Date();

  const nextBill = resolveOwnerNextSubscriptionCharge(
    {
      createdAt: owner.createdAt,
      ownerSubscriptionNextChargeAt: owner.ownerSubscriptionNextChargeAt,
    },
    paidAt,
  ).at;

  return sendOwnerSubscriptionPaymentReceiptEmail({
    to,
    ownerName: owner.name?.trim() || owner.salonName?.trim() || "there",
    salonName: owner.salonName?.trim() || owner.name?.trim() || "your workspace",
    planLabel: planLabelFromEnum(owner.selectedPlan),
    amountUsd: paidCents / 100,
    paidAt,
    stripeInvoiceId,
    invoiceNumber: invoice.number ?? null,
    nextBillDate: nextBill,
    ownerId: owner.id,
    subjectKey: receiptSubjectKey(stripeInvoiceId),
  });
}
