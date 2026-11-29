import type { PrismaClient } from "@/generated/prisma/client";
import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { handleStripeTenantPaymentIntent } from "@/lib/handle-stripe-tenant-payment-intent";
import { refreshOwnerStripeConnectForCheckout } from "@/lib/stripe-connect-owner-sync";
import { resolveTenantCheckoutStripe, type TenantCheckoutStripeOwner } from "@/lib/tenant-checkout-stripe";
import { syncPendingSquareHostedPaymentsForTenant } from "@/lib/square-hosted-checkout-sync";
import { unsealOwnerPaymentSecrets } from "@/lib/owner-payment-secrets";

const OWNER_SELECT = {
  id: true,
  paymentMode: true,
  acceptStripePayments: true,
  acceptSquarePayments: true,
  stripePublishableKey: true,
  stripeSecretKey: true,
  stripeConnectAccountId: true,
  stripeConnectChargesEnabled: true,
  stripeConnectPayoutsEnabled: true,
} as const;

type OwnerRow = TenantCheckoutStripeOwner & { id: string; acceptSquarePayments: boolean };

/** Stripe PI statuses where funds may have left the renter's bank — sync DB from live Stripe. */
const STRIPE_RECONCILE_STATUSES = new Set([
  "succeeded",
  "processing",
  "requires_confirmation",
  "requires_action",
]);

export function stripePaymentIntentShouldReconcile(status: string | null | undefined): boolean {
  return STRIPE_RECONCILE_STATUSES.has((status ?? "").toLowerCase());
}

async function resolveInvoiceOwner(
  db: PrismaClient,
  invoiceId: string,
): Promise<{ invoiceId: string; tenantId: string; ownerId: string; owner: OwnerRow } | null> {
  const invoice = await db.invoice.findUnique({
    where: { id: invoiceId },
    select: {
      id: true,
      status: true,
      tenantId: true,
      tenant: {
        select: {
          location: {
            select: {
              ownerId: true,
              owner: { select: OWNER_SELECT },
            },
          },
          suite: {
            select: {
              location: {
                select: {
                  ownerId: true,
                  owner: { select: OWNER_SELECT },
                },
              },
            },
          },
        },
      },
    },
  });
  if (!invoice || invoice.status === "PAID") return null;

  const ownerId = invoice.tenant.suite?.location?.ownerId ?? invoice.tenant.location?.ownerId ?? null;
  const ownerRaw = invoice.tenant.suite?.location?.owner ?? invoice.tenant.location?.owner ?? null;
  if (!ownerId || !ownerRaw) return null;

  const ownerUnsealed = unsealOwnerPaymentSecrets(ownerRaw);
  const ownerSynced = await refreshOwnerStripeConnectForCheckout(db, ownerId, {
    ...ownerUnsealed,
    acceptCashPayments: false,
    acceptSquarePayments: ownerUnsealed.acceptSquarePayments,
  });

  return {
    invoiceId: invoice.id,
    tenantId: invoice.tenantId,
    ownerId,
    owner: ownerSynced as OwnerRow,
  };
}

/** Stripe client for an invoice's workspace (owner-direct keys or platform collect). */
export async function resolveCheckoutStripeForInvoice(
  db: PrismaClient,
  invoiceId: string,
): Promise<{ ok: true; stripe: Stripe } | { ok: false }> {
  const ctx = await resolveInvoiceOwner(db, invoiceId);
  if (!ctx) return { ok: false };
  const checkoutStripe = await resolveTenantCheckoutStripe(ctx.owner);
  if (!checkoutStripe.ok) return { ok: false };
  return { ok: true, stripe: checkoutStripe.stripe };
}

/** Pull Stripe PaymentIntent status for one invoice and settle if Stripe shows succeeded. */
export async function reconcileInvoiceStripePayments(
  db: PrismaClient,
  invoiceId: string,
): Promise<{ paid: boolean; checked: number }> {
  const ctx = await resolveInvoiceOwner(db, invoiceId);
  if (!ctx) {
    const row = await db.invoice.findUnique({ where: { id: invoiceId }, select: { status: true } });
    return { paid: row?.status === "PAID", checked: 0 };
  }

  const checkoutStripe = await resolveTenantCheckoutStripe(ctx.owner);
  if (!checkoutStripe.ok) {
    return { paid: false, checked: 0 };
  }

  const payments = await db.payment.findMany({
    where: {
      invoiceId,
      stripePaymentIntentId: { not: null },
      recordStatus: { in: ["PENDING", "FAILED"] },
    },
    select: { stripePaymentIntentId: true, stripeStatus: true },
    orderBy: { createdAt: "desc" },
    take: 12,
  });

  let checked = 0;
  for (const row of payments) {
    const piId = row.stripePaymentIntentId?.trim();
    if (!piId) continue;
    checked += 1;
    try {
      const intent = await checkoutStripe.stripe.paymentIntents.retrieve(piId);
      if (stripePaymentIntentShouldReconcile(intent.status)) {
        await handleStripeTenantPaymentIntent(checkoutStripe.stripe, intent);
      } else if ((row.stripeStatus ?? "") !== intent.status) {
        await db.payment.updateMany({
          where: { stripePaymentIntentId: piId },
          data: { stripeStatus: intent.status },
        });
      }
    } catch (e) {
      console.error(`[reconcile-stripe] invoice=${invoiceId} pi=${piId}`, e);
    }
    const fresh = await db.invoice.findUnique({ where: { id: invoiceId }, select: { status: true } });
    if (fresh?.status === "PAID") {
      return { paid: true, checked };
    }
  }

  const fresh = await db.invoice.findUnique({ where: { id: invoiceId }, select: { status: true } });
  return { paid: fresh?.status === "PAID", checked };
}

/** Batch reconcile open invoices with processor activity (Stripe + Square). Run before overdue/late-fee/autopay. */
export async function reconcileStaleTenantPayments(opts?: {
  limit?: number;
}): Promise<{ checkedInvoices: number; invoicesPaid: number; squareSettled: number }> {
  const limit = opts?.limit ?? 150;
  const db = prisma;

  const open = await db.invoice.findMany({
    where: {
      status: { in: ["PENDING", "OVERDUE"] },
      OR: [
        {
          payments: {
            some: {
              stripePaymentIntentId: { not: null },
              recordStatus: { in: ["PENDING", "FAILED"] },
            },
          },
        },
        {
          payments: {
            some: {
              recordStatus: { in: ["PENDING", "FAILED"] },
              OR: [{ squarePaymentId: { not: null } }, { squareOrderId: { not: null } }],
            },
          },
        },
      ],
    },
    select: { id: true, tenantId: true },
    orderBy: { updatedAt: "asc" },
    take: limit,
  });

  let invoicesPaid = 0;
  const squareTenants = new Set<string>();

  for (const inv of open) {
    const stripeResult = await reconcileInvoiceStripePayments(db, inv.id);
    if (stripeResult.paid) {
      invoicesPaid += 1;
      continue;
    }
    squareTenants.add(inv.tenantId);
  }

  let squareSettled = 0;
  for (const tenantId of squareTenants) {
    const stillOpen = await db.invoice.count({
      where: { tenantId, status: { in: ["PENDING", "OVERDUE"] } },
    });
    if (!stillOpen) continue;
    const sq = await syncPendingSquareHostedPaymentsForTenant(db, tenantId);
    squareSettled += sq.settled;
    if (sq.settled > 0) invoicesPaid += 1;
  }

  return { checkedInvoices: open.length, invoicesPaid, squareSettled };
}

/** True when autopay should wait — Stripe PI still processing or succeeded but not synced yet. */
export async function stripeBlocksNewAutopayCharge(
  stripe: Stripe,
  invoiceId: string,
): Promise<{ block: boolean; reconciledPaid: boolean }> {
  const pending = await prisma.payment.findMany({
    where: {
      invoiceId,
      recordStatus: { in: ["PENDING", "FAILED"] },
      stripePaymentIntentId: { not: null },
    },
    select: { stripePaymentIntentId: true },
    orderBy: { createdAt: "desc" },
    take: 8,
  });

  for (const row of pending) {
    const piId = row.stripePaymentIntentId?.trim();
    if (!piId) continue;
    try {
      const pi = await stripe.paymentIntents.retrieve(piId);
      if (pi.status === "processing" || pi.status === "requires_action") {
        return { block: true, reconciledPaid: false };
      }
      if (pi.status === "succeeded") {
        await handleStripeTenantPaymentIntent(stripe, pi);
        const fresh = await prisma.invoice.findUnique({ where: { id: invoiceId }, select: { status: true } });
        if (fresh?.status === "PAID") {
          return { block: true, reconciledPaid: true };
        }
      }
    } catch {
      // ignore retrieve errors — allow retry
    }
  }

  return { block: false, reconciledPaid: false };
}
