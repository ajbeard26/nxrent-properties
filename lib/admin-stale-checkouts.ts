import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { syncSquareHostedPayment } from "@/lib/square-hosted-checkout-sync";
import {
  reconcileInvoiceStripePayments,
  reconcileStaleTenantPayments,
  resolveCheckoutStripeForInvoice,
} from "@/lib/reconcile-tenant-invoice-payments";

const STALE_CHECKOUT_MS = 2 * 60 * 60 * 1000;

export function staleCheckoutBefore(now = Date.now()) {
  return new Date(now - STALE_CHECKOUT_MS);
}

const squareHostedPendingWhere: Prisma.PaymentWhereInput = {
  recordStatus: "PENDING",
  method: "CARD",
  squarePaymentId: null,
  OR: [
    { squareOrderId: { not: null } },
    {
      AND: [
        { note: { contains: "Square checkout", mode: "insensitive" } },
        { NOT: { note: { contains: "in-app", mode: "insensitive" } } },
      ],
    },
  ],
};

const stripeCheckoutPendingWhere: Prisma.PaymentWhereInput = {
  recordStatus: "PENDING",
  stripePaymentIntentId: { not: null },
  method: { in: ["CARD", "ACH"] },
  stripeStatus: {
    in: ["requires_payment_method", "requires_confirmation", "requires_action", "processing"],
  },
};

/** Stripe rows eligible for the stale queue (in-flight ACH `processing` is normal for days). */
function stripeStaleCheckoutWhere(staleBefore = staleCheckoutBefore()): Prisma.PaymentWhereInput {
  return {
    OR: [
      {
        recordStatus: "PENDING",
        method: "CARD",
        stripePaymentIntentId: { not: null },
        stripeStatus: {
          in: ["requires_payment_method", "requires_confirmation", "requires_action", "processing"],
        },
        createdAt: { lt: staleBefore },
      },
      {
        recordStatus: "PENDING",
        method: "ACH",
        stripePaymentIntentId: { not: null },
        stripeStatus: {
          in: ["requires_payment_method", "requires_confirmation", "requires_action"],
        },
        createdAt: { lt: staleBefore },
      },
    ],
  };
}

const rowSelect = {
  id: true,
  amount: true,
  createdAt: true,
  note: true,
  invoiceId: true,
  method: true,
  squareOrderId: true,
  stripePaymentIntentId: true,
  stripeStatus: true,
  tenant: {
    select: {
      name: true,
      location: {
        select: {
          owner: { select: { email: true, salonName: true, paymentMode: true } },
        },
      },
    },
  },
} as const;

type RowDb = Prisma.PaymentGetPayload<{ select: typeof rowSelect }>;

function mapSquareRow(r: RowDb) {
  return {
    id: r.id,
    provider: "square" as const,
    amount: r.amount,
    createdAt: r.createdAt.toISOString(),
    note: r.note,
    invoiceId: r.invoiceId,
    externalId: r.squareOrderId,
    methodLabel: "Card (hosted)",
    stripeStatus: null,
    tenantName: r.tenant.name,
    ownerEmail: r.tenant.location.owner.email,
    salonName: r.tenant.location.owner.salonName,
  };
}

function mapStripeRow(r: RowDb) {
  return {
    id: r.id,
    provider: "stripe" as const,
    amount: r.amount,
    createdAt: r.createdAt.toISOString(),
    note: r.note,
    invoiceId: r.invoiceId,
    externalId: r.stripePaymentIntentId,
    methodLabel: r.method === "ACH" ? "Bank (ACH)" : "Card",
    stripeStatus: r.stripeStatus,
    tenantName: r.tenant.name,
    ownerEmail: r.tenant.location.owner.email,
    salonName: r.tenant.location.owner.salonName,
    ownerPaymentMode: r.tenant.location.owner.paymentMode,
  };
}

export async function loadStaleCheckoutOps(prisma: PrismaClient) {
  await reconcileStaleTenantPayments({ limit: 120 }).catch((e) => {
    console.error("[admin-stale-checkouts] reconcileStaleTenantPayments", e);
  });
  // Include stale rows whose invoice was already marked paid by another path.
  // Provider confirmation must be checked before presenting a checkout as abandoned.
  const squareCandidates = await prisma.payment.findMany({ where: { ...squareHostedPendingWhere, createdAt: { lt: staleCheckoutBefore() } }, select: { id: true }, orderBy: { createdAt: "asc" }, take: 8 });
  await Promise.allSettled(squareCandidates.map((payment) => syncSquareHostedPayment(prisma, payment.id)));
  const notificationsPending = await prisma.payment.count({ where: { settlementNotifyPending: true, recordStatus: "CONFIRMED", invoice: { status: "PAID" } } });

  const staleBefore = staleCheckoutBefore();
  const stripeStaleWhere = stripeStaleCheckoutWhere(staleBefore);

  const [
    squarePendingTotal,
    squareStaleCount,
    stripePendingTotal,
    stripeStaleCount,
    squareRows,
    stripeRows,
  ] = await Promise.all([
    prisma.payment.count({ where: squareHostedPendingWhere }),
    prisma.payment.count({
      where: { ...squareHostedPendingWhere, createdAt: { lt: staleBefore } },
    }),
    prisma.payment.count({ where: stripeCheckoutPendingWhere }),
    prisma.payment.count({ where: stripeStaleWhere }),
    prisma.payment.findMany({
      where: { ...squareHostedPendingWhere, createdAt: { lt: staleBefore } },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: rowSelect,
    }),
    prisma.payment.findMany({
      where: stripeStaleWhere,
      orderBy: { createdAt: "desc" },
      take: 100,
      select: rowSelect,
    }),
  ]);

  return {
    summary: {
      notificationsPending,
      staleThresholdHours: STALE_CHECKOUT_MS / (60 * 60 * 1000),
      square: { pendingTotal: squarePendingTotal, staleCount: squareStaleCount },
      stripe: { pendingTotal: stripePendingTotal, staleCount: stripeStaleCount },
    },
    square: { rows: squareRows.map(mapSquareRow) },
    stripe: { rows: stripeRows.map(mapStripeRow) },
  };
}

async function tryCancelStripePaymentIntent(
  prisma: PrismaClient,
  invoiceId: string | null,
  stripePaymentIntentId: string,
) {
  if (!invoiceId) return;
  const checkout = await resolveCheckoutStripeForInvoice(prisma, invoiceId);
  if (!checkout.ok) return;
  try {
    const pi = await checkout.stripe.paymentIntents.retrieve(stripePaymentIntentId);
    if (
      pi.status === "requires_payment_method" ||
      pi.status === "requires_confirmation" ||
      pi.status === "requires_action"
    ) {
      await checkout.stripe.paymentIntents.cancel(stripePaymentIntentId);
    }
  } catch {
    /* Best effort — row is still voided locally */
  }
}

function isSquareStalePayment(payment: {
  recordStatus: string;
  squarePaymentId: string | null;
  squareOrderId: string | null;
  note: string | null;
  stripePaymentIntentId: string | null;
}) {
  if (payment.recordStatus !== "PENDING" || payment.squarePaymentId || payment.stripePaymentIntentId) {
    return false;
  }
  if (payment.squareOrderId) return true;
  const note = (payment.note ?? "").toLowerCase();
  return note.includes("square checkout") && !note.includes("in-app");
}

function isStripeStalePayment(
  payment: {
    recordStatus: string;
    stripePaymentIntentId: string | null;
    stripeStatus: string | null;
    method: string;
    createdAt?: Date;
  },
  now = Date.now(),
) {
  if (payment.recordStatus !== "PENDING" || !payment.stripePaymentIntentId) return false;
  if (payment.method !== "CARD" && payment.method !== "ACH") return false;
  const status = (payment.stripeStatus ?? "").toLowerCase();
  const createdAt = payment.createdAt?.getTime() ?? now;
  const ageMs = now - createdAt;

  if (payment.method === "ACH" && status === "processing") {
    return false;
  }

  if (
    status === "requires_payment_method" ||
    status === "requires_confirmation" ||
    status === "requires_action"
  ) {
    return ageMs >= STALE_CHECKOUT_MS;
  }

  if (status === "processing" && payment.method === "CARD") {
    return ageMs >= STALE_CHECKOUT_MS;
  }

  return false;
}

export async function voidStaleCheckoutPayment(
  prisma: PrismaClient,
  paymentId: string,
  note = "Voided by admin — stale checkout",
) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    select: {
      id: true,
      invoiceId: true,
      recordStatus: true,
      squarePaymentId: true,
      squareOrderId: true,
      note: true,
      stripePaymentIntentId: true,
      stripeStatus: true,
      method: true,
      createdAt: true,
    },
  });

  if (!payment) {
    return { ok: false as const, status: 404, error: "Payment record not found" };
  }
  if (payment.recordStatus !== "PENDING") {
    return { ok: false as const, status: 400, error: "Only PENDING payment rows can be cleared" };
  }

  const square = isSquareStalePayment(payment);
  const stripe = isStripeStalePayment(payment);
  if (!square && !stripe) {
    return { ok: false as const, status: 400, error: "This row is not a clearable stale checkout" };
  }
  if (square && payment.squarePaymentId) {
    return {
      ok: false as const,
      status: 400,
      error: "Cannot clear a payment that already has a confirmed Square payment ID",
    };
  }
  if (square) {
    if (payment.createdAt >= staleCheckoutBefore()) return { ok: false as const, status: 409, error: "This checkout is not stale yet." };
    try {
      const result = await syncSquareHostedPayment(prisma, payment.id);
      if (result.settled || result.canceled) {
        const live = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId }, select: { id: true, recordStatus: true } });
        return { ok: true as const, reconciled: true as const, payment: live, provider: "square" as const };
      }
      return { ok: false as const, status: 409, error: "Square still shows an open or processing checkout. It has not been cleared. Cancel the unpaid checkout in Square before clearing it here." };
    } catch (error) {
      return { ok: false as const, status: 409, error: error instanceof Error ? error.message : "Square could not be verified. Checkout was not cleared." };
    }
  }

  if (stripe && payment.stripePaymentIntentId && payment.invoiceId) {
    await reconcileInvoiceStripePayments(prisma, payment.invoiceId);
    const live = await prisma.payment.findUnique({
      where: { id: paymentId },
      select: {
        id: true,
        recordStatus: true,
        stripeStatus: true,
        method: true,
        createdAt: true,
        stripePaymentIntentId: true,
      },
    });
    if (live && !isStripeStalePayment(live)) {
      return {
        ok: true as const,
        reconciled: true as const,
        payment: { id: live.id, recordStatus: live.recordStatus },
        provider: "stripe" as const,
      };
    }
    await tryCancelStripePaymentIntent(prisma, payment.invoiceId, payment.stripePaymentIntentId);
  }

  const changed = await prisma.payment.updateMany({
    where: { id: paymentId, recordStatus: "PENDING" },
    data: { recordStatus: "FAILED", note },
  });
  const updated = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId }, select: { id: true, recordStatus: true } });
  if (!changed.count) return { ok: true as const, reconciled: true as const, payment: updated, provider: "stripe" as const };

  return { ok: true as const, payment: updated, provider: square ? ("square" as const) : ("stripe" as const) };
}

export async function clearAllStaleCheckouts(prisma: PrismaClient, provider: "square" | "stripe") {
  const staleBefore = staleCheckoutBefore();
  const where =
    provider === "square"
      ? { ...squareHostedPendingWhere, createdAt: { lt: staleBefore } }
      : stripeStaleCheckoutWhere(staleBefore);

  const rows = await prisma.payment.findMany({
    where,
    select: {
      id: true,
      invoiceId: true,
      stripePaymentIntentId: true,
    },
    take: provider === "square" ? 25 : 500,
  });

  {
    let cleared = 0;
    let reconciled = 0;
    let blocked = 0;
    for (const row of rows) {
      const result = await voidStaleCheckoutPayment(
        prisma,
        row.id,
        `Voided by admin — bulk clear stale ${provider} checkout`,
      );
      if (!result.ok) { blocked++; continue; }
      if ("reconciled" in result && result.reconciled) reconciled += 1;
      else cleared += 1;
    }
    return { cleared, reconciled, blocked, provider };
  }
}
