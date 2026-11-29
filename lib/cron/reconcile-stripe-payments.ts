import { retrySquareSettlementNotifications } from "@/lib/square-settlement-notifications";
import { prisma } from "@/lib/prisma";
import {
  reconcileInvoiceStripePayments,
  reconcileStaleTenantPayments,
  resolveCheckoutStripeForInvoice,
} from "@/lib/reconcile-tenant-invoice-payments";
import { abandonStaleStripeCheckoutIntents } from "@/lib/stripe-abandon-stale-checkout";
import { staleCheckoutBefore } from "@/lib/admin-stale-checkouts";

type ReconcileStripePaymentsResult = {
  ok: true;
  passes: number;
  checkedInvoices: number;
  invoicesPaid: number;
  squareSettled: number;
  staleInvoicesCleaned: number;
  abandonedRows: number;
};

/** Daily sync: pull Stripe PI status for open invoices, settle succeeded ACH, prune abandoned checkout rows. */
export async function reconcileStripePaymentsCron(opts?: {
  invoiceLimit?: number;
  maxPasses?: number;
}): Promise<ReconcileStripePaymentsResult> {
  const invoiceLimit = opts?.invoiceLimit ?? 500;
  const maxPasses = opts?.maxPasses ?? 3;

  let checkedInvoices = 0;
  let invoicesPaid = 0;
  let squareSettled = 0;
  let passes = 0;

  for (passes = 0; passes < maxPasses; passes += 1) {
    const batch = await reconcileStaleTenantPayments({ limit: invoiceLimit });
    checkedInvoices += batch.checkedInvoices;
    invoicesPaid += batch.invoicesPaid;
    squareSettled += batch.squareSettled;
    if (batch.invoicesPaid === 0 && batch.checkedInvoices === 0) break;
    if (batch.invoicesPaid === 0) break;
  }

  await retrySquareSettlementNotifications(prisma);

  const staleBefore = staleCheckoutBefore();
  const staleInvoices = await prisma.invoice.findMany({
    where: {
      status: { in: ["PENDING", "OVERDUE"] },
      payments: {
        some: {
          recordStatus: "PENDING",
          stripePaymentIntentId: { not: null },
          method: { in: ["CARD", "ACH"] },
          createdAt: { lt: staleBefore },
        },
      },
    },
    select: { id: true },
    take: invoiceLimit,
  });

  let abandonedRows = 0;
  for (const inv of staleInvoices) {
    await reconcileInvoiceStripePayments(prisma, inv.id);
    const fresh = await prisma.invoice.findUnique({ where: { id: inv.id }, select: { status: true } });
    if (fresh?.status === "PAID") continue;

    const checkout = await resolveCheckoutStripeForInvoice(prisma, inv.id);
    const count = await abandonStaleStripeCheckoutIntents(
      prisma,
      inv.id,
      checkout.ok ? checkout.stripe : null,
    );
    abandonedRows += count;
  }

  return {
    ok: true,
    passes: passes + 1,
    checkedInvoices,
    invoicesPaid,
    squareSettled,
    staleInvoicesCleaned: staleInvoices.length,
    abandonedRows,
  };
}
