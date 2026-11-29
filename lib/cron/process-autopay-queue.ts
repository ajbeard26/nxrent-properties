import { prisma } from "@/lib/prisma";
import { canUseAutopay } from "@/lib/plans";
import { isAutopayKillSwitchActive } from "@/lib/platform-kill-switches";
import { createReceiptCode } from "@/lib/referral-constants";
import {
  applyAchPerPaymentSurchargeCents,
  computeOnlineChargeBreakdown,
} from "@/lib/online-convenience-fee";
import { resolveTenantInvoiceConvenience } from "@/lib/platform-collect-renter-fees";
import { squareConnectBaseUrl } from "@/lib/square-connect-base-url";
import { notifyPaymentSettledSideEffects } from "@/lib/payment-settled-notifications";
import { applyAccountCreditToInvoice } from "@/lib/apply-account-credit-to-invoice";
import { resolveTenantCheckoutStripe } from "@/lib/tenant-checkout-stripe";
import {
  reconcileInvoiceStripePayments,
  stripeBlocksNewAutopayCharge,
} from "@/lib/reconcile-tenant-invoice-payments";
import {
  createSquareIdempotencyKey,
  createSquareReferenceId,
} from "@/lib/square-request-ids";
import { stripeIdempotencyKey } from "@/lib/stripe-idempotency";
import { hasLegacySquareAchBankOnFile } from "@/lib/payment-options";
import { unsealOwnerPaymentSecrets } from "@/lib/owner-payment-secrets";
import { ensureSquareAccessToken } from "@/lib/square-token-refresh";

const AUTOPAY_LEASE_MS = 20 * 60 * 1000;

async function claimAutopayInvoice(invoiceId: string, now: Date): Promise<boolean> {
  const claimed = await prisma.invoice.updateMany({
    where: {
      id: invoiceId,
      status: { in: ["PENDING", "OVERDUE"] },
      OR: [{ autopayLeaseUntil: null }, { autopayLeaseUntil: { lt: now } }],
    },
    data: { autopayLeaseUntil: new Date(now.getTime() + AUTOPAY_LEASE_MS) },
  });
  return claimed.count === 1;
}

async function releaseAutopayLease(invoiceId: string) {
  await prisma.invoice.update({
    where: { id: invoiceId },
    data: { autopayLeaseUntil: null },
  });
}
import { recoveryNextAtAfterStage } from "@/lib/payment-recovery-schedule";
import {
  bankDebitAllowedForCountry,
  paymentCurrencyCode,
  squarePaymentCurrency,
} from "@/lib/workspace-locale";

async function squareFetch(baseUrl: string, ownerToken: string, path: string, init: RequestInit) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${ownerToken}`,
      "Square-Version": "2025-01-15",
      ...(init.headers || {}),
    },
  });
  const data = await res.json().catch(() => null);
  return { res, data };
}

type AutopayQueueResult = {
  ok: true;
  processed: number;
  results: { invoiceId: string; ok: boolean; provider?: string; error?: string }[];
};

/** Charges saved Stripe/Square methods for open invoices (autopay tenants). */
export async function processAutopayQueue(): Promise<AutopayQueueResult> {
  if (await isAutopayKillSwitchActive()) {
    return { ok: true, processed: 0, results: [] };
  }

  const now = new Date();
  const invoices = await prisma.invoice.findMany({
    where: {
      status: { in: ["PENDING", "OVERDUE"] },
      OR: [{ status: "OVERDUE" }, { dueDate: null }, { dueDate: { lte: now } }],
      tenant: {
        autoPayEnabled: true,
        paymentProvider: { not: null },
        OR: [
          { location: { owner: { closureRequestedAt: null } } },
          { suite: { location: { owner: { closureRequestedAt: null } } } },
        ],
      },
    },
    orderBy: { createdAt: "asc" },
    take: 100,
    select: {
      id: true,
      amount: true,
      tenantId: true,
      billingPeriodKey: true,
      tenant: {
        select: {
          id: true,
          autoPayEnabled: true,
          autoPayUseAccountCredit: true,
          paymentProvider: true,
          paymentMethod: true,
          stripeCustomerId: true,
          stripePaymentMethodId: true,
          squareCardId: true,
          squareBankAccountId: true,
          squareBankAuthToken: true,
          location: { select: { ownerId: true } },
          suite: {
            select: {
              location: {
                select: {
                  ownerId: true,
                  owner: {
                    select: {
                      id: true,
                      country: true,
                      currency: true,
                      selectedPlan: true,
                      paymentMode: true,
                      acceptStripePayments: true,
                      acceptSquarePayments: true,
                      squareApplicationId: true,
                      squareAccessToken: true,
                      squareRefreshToken: true,
                      squareTokenExpiresAt: true,
                      squareViaOAuthConnect: true,
                      squareLocationId: true,
                      stripePublishableKey: true,
                      stripeSecretKey: true,
                      onlineConvenienceFeeEnabled: true,
                      onlineConvenienceFeePercent: true,
                      onlineConvenienceFeeFlatCents: true,
                      convenienceFeeSplitMode: true,
                      cardConvenienceFeeEnabled: true,
                      cardConvenienceFeePercent: true,
                      cardConvenienceFeeFlatCents: true,
                      achConvenienceFeeEnabled: true,
                      achConvenienceFeePercent: true,
                      achConvenienceFeeFlatCents: true,
                      stripeConnectAccountId: true,
                      stripeConnectChargesEnabled: true,
                      stripeConnectPayoutsEnabled: true,
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  const results: { invoiceId: string; ok: boolean; provider?: string; error?: string }[] = [];

  for (const inv of invoices) {
    const tenant = inv.tenant;
    const ownerId = tenant.suite?.location?.ownerId ?? tenant.location?.ownerId;
    if (!ownerId) {
      results.push({ invoiceId: inv.id, ok: false, error: "Unable to resolve workspace owner" });
      continue;
    }
    const provider = tenant.paymentProvider || "";

    const already = await prisma.payment.findFirst({
      where: { invoiceId: inv.id, recordStatus: "CONFIRMED" },
      select: { id: true },
    });
    if (already) {
      results.push({ invoiceId: inv.id, ok: true, provider: provider || undefined });
      continue;
    }

    const stripeReconcile = await reconcileInvoiceStripePayments(prisma, inv.id);
    if (stripeReconcile.paid) {
      results.push({ invoiceId: inv.id, ok: true, provider: provider || undefined });
      continue;
    }

    const inFlight = await prisma.payment.findFirst({
      where: {
        invoiceId: inv.id,
        recordStatus: "PENDING",
        OR: [{ stripePaymentIntentId: { not: null } }, { squarePaymentId: { not: null } }],
      },
      select: { id: true },
    });
    if (inFlight) {
      results.push({ invoiceId: inv.id, ok: true, provider: provider || undefined });
      continue;
    }

    let releaseLease = false;
    try {
      const salonOwner =
        tenant.suite?.location?.owner ??
        (await prisma.salonOwner.findUnique({
          where: { id: ownerId },
          select: {
            id: true,
            country: true,
            currency: true,
            selectedPlan: true,
            paymentMode: true,
            acceptStripePayments: true,
            acceptSquarePayments: true,
            squareApplicationId: true,
            squareAccessToken: true,
            squareRefreshToken: true,
            squareTokenExpiresAt: true,
            squareViaOAuthConnect: true,
            squareLocationId: true,
            stripePublishableKey: true,
            stripeSecretKey: true,
            onlineConvenienceFeeEnabled: true,
            onlineConvenienceFeePercent: true,
            onlineConvenienceFeeFlatCents: true,
            convenienceFeeSplitMode: true,
            cardConvenienceFeeEnabled: true,
            cardConvenienceFeePercent: true,
            cardConvenienceFeeFlatCents: true,
            achConvenienceFeeEnabled: true,
            achConvenienceFeePercent: true,
            achConvenienceFeeFlatCents: true,
            stripeConnectAccountId: true,
            stripeConnectChargesEnabled: true,
            stripeConnectPayoutsEnabled: true,
          },
        }));
      if (!salonOwner) {
        throw new Error("Workspace owner not found");
      }
      if (!canUseAutopay(salonOwner.selectedPlan)) {
        results.push({ invoiceId: inv.id, ok: true, provider: provider || undefined });
        continue;
      }

      const ownerSynced = unsealOwnerPaymentSecrets(salonOwner);

      if (provider === "STRIPE") {
        const checkoutStripe = await resolveTenantCheckoutStripe(ownerSynced);
        if (checkoutStripe.ok) {
          const gate = await stripeBlocksNewAutopayCharge(checkoutStripe.stripe, inv.id);
          if (gate.reconciledPaid) {
            results.push({ invoiceId: inv.id, ok: true, provider: "STRIPE" });
            continue;
          }
          if (gate.block) {
            results.push({ invoiceId: inv.id, ok: true, provider: "STRIPE" });
            continue;
          }
        }
      }

      const claimed = await claimAutopayInvoice(inv.id, now);
      if (!claimed) {
        results.push({ invoiceId: inv.id, ok: true, provider: provider || undefined });
        continue;
      }
      releaseLease = true;

      if (tenant.autoPayUseAccountCredit) {
        const creditApplied = await prisma.$transaction(async (tx) => {
          const applied = await applyAccountCreditToInvoice({
            tx,
            tenantId: tenant.id,
            invoiceId: inv.id,
            billingPeriodKey: inv.billingPeriodKey ?? null,
          });
          if (!applied.ok) return { ok: false as const, error: applied.error };
          if (applied.fullyCovered) {
            await tx.invoice.update({
              where: { id: inv.id },
              data: { status: "PAID", paidAt: new Date() },
            });
            await tx.payment.create({
              data: {
                tenantId: tenant.id,
                invoiceId: inv.id,
                amount: Math.round(applied.creditApplied * 100) / 100,
                method: "MANUAL",
                recordStatus: "CONFIRMED",
                receiptCode: createReceiptCode(),
                note: "Autopay — paid with account credit",
              },
            });
          }
          return { ok: true as const, fullyCovered: applied.fullyCovered, creditApplied: applied.creditApplied };
        });

        if (!creditApplied.ok) {
          throw new Error(creditApplied.error);
        }
        if (creditApplied.fullyCovered) {
          void notifyPaymentSettledSideEffects({
            invoiceId: inv.id,
            tenantId: tenant.id,
            amount: inv.amount,
            method: "Account credit (autopay)",
            ownerIdHint: ownerId,
          }).catch(() => {});
          results.push({ invoiceId: inv.id, ok: true, provider: provider || undefined });
          continue;
        }
      }

      const freshInvoice = await prisma.invoice.findUnique({
        where: { id: inv.id },
        select: { amount: true },
      });
      const balanceDue = freshInvoice?.amount ?? inv.amount;

      const methodForFees =
        tenant.paymentMethod === "ACH" ? ("ach" as const) : ("card" as const);
      const { settings: feeSettingsResolved, achPerPaymentSurchargeCents } =
        await resolveTenantInvoiceConvenience(prisma, ownerSynced, methodForFees);
      let autopayBreakdown = computeOnlineChargeBreakdown(balanceDue, feeSettingsResolved);
      if (methodForFees === "ach" && achPerPaymentSurchargeCents > 0) {
        autopayBreakdown = applyAchPerPaymentSurchargeCents(autopayBreakdown, achPerPaymentSurchargeCents);
      }

      if (provider === "STRIPE") {
        const checkoutStripe = await resolveTenantCheckoutStripe(ownerSynced);
        if (!checkoutStripe.ok) {
          throw new Error(checkoutStripe.error);
        }
        const stripe = checkoutStripe.stripe;
        if (!tenant.stripeCustomerId || !tenant.stripePaymentMethodId) {
          throw new Error("Tenant does not have a saved Stripe payment method");
        }
        if (tenant.paymentMethod !== "CARD" && tenant.paymentMethod !== "ACH") {
          throw new Error("Unsupported Stripe payment method for autopay");
        }
        if (tenant.paymentMethod === "ACH" && !bankDebitAllowedForCountry(ownerSynced.country)) {
          throw new Error("Bank (ACH) autopay is only available for United States salons");
        }
        const cents = Math.round(autopayBreakdown.total * 100);
        const stripeNote =
          autopayBreakdown.fee > 0
            ? `Autopay (Stripe) · balance $${autopayBreakdown.baseSubtotal.toFixed(2)} + fee $${autopayBreakdown.fee.toFixed(2)}`
            : "Autopay (Stripe) processing";
        const reusable = await prisma.payment.findFirst({
          where: {
            invoiceId: inv.id,
            recordStatus: "PENDING",
            stripePaymentIntentId: null,
            squarePaymentId: null,
          },
          orderBy: { createdAt: "desc" },
          select: { id: true },
        });
        const payment =
          reusable ??
          (await prisma.payment.create({
            data: {
              tenantId: tenant.id,
              invoiceId: inv.id,
              amount: autopayBreakdown.total,
              method: tenant.paymentMethod === "ACH" ? "ACH" : "CARD",
              recordStatus: "PENDING",
              receiptCode: createReceiptCode(),
              note: stripeNote,
            },
            select: { id: true },
          }));

        let intent;
        try {
          intent = await stripe.paymentIntents.create(
            {
              amount: cents,
              currency: paymentCurrencyCode(ownerSynced.currency),
              customer: tenant.stripeCustomerId,
              payment_method: tenant.stripePaymentMethodId,
              off_session: true,
              confirm: true,
              description: "Salon rent payment processed by the salon owner's connected Stripe account.",
              metadata: {
                kind: "autopay",
                ownerId,
                tenantId: tenant.id,
                invoiceId: inv.id,
                paymentId: payment.id,
                saveMethodOnFile: "0",
                invoiceBalance: autopayBreakdown.baseSubtotal.toFixed(2),
                convenienceFee: autopayBreakdown.fee > 0 ? autopayBreakdown.fee.toFixed(2) : "0",
                processorDisclosure:
                  "Payment is processed by the salon owner through their connected payment provider.",
              },
            },
            { idempotencyKey: stripeIdempotencyKey("autopay", payment.id) },
          );
        } catch (chargeError) {
          await prisma.payment.update({
            where: { id: payment.id },
            data: {
              recordStatus: "FAILED",
              note: chargeError instanceof Error ? chargeError.message.slice(0, 400) : "Autopay (Stripe) failed",
              recoveryReason: "FAILED",
              recoveryStage: 0,
              recoveryNextAt: recoveryNextAtAfterStage(0),
            },
          });
          throw chargeError;
        }

        await prisma.payment.update({
          where: { id: payment.id },
          data: {
            amount: autopayBreakdown.total,
            recordStatus: intent.status === "succeeded" ? "CONFIRMED" : "PENDING",
            note:
              autopayBreakdown.fee > 0
                ? stripeNote
                : intent.status === "succeeded"
                  ? "Autopay (Stripe) settled"
                  : "Autopay (Stripe) processing",
            stripePaymentIntentId: intent.id,
            stripeStatus: intent.status,
            settledAt: intent.status === "succeeded" ? new Date() : undefined,
          },
        });

        if (intent.status === "succeeded") {
          await prisma.invoice.update({
            where: { id: inv.id },
            data: { status: "PAID", paidAt: new Date() },
          });
          void notifyPaymentSettledSideEffects({
            invoiceId: inv.id,
            tenantId: tenant.id,
            amount: autopayBreakdown.total,
            method: tenant.paymentMethod === "ACH" ? "Stripe ACH (autopay)" : "Stripe (autopay)",
            ownerIdHint: ownerId,
          }).catch(() => {});
        }

        results.push({ invoiceId: inv.id, ok: true, provider: "STRIPE" });
        continue;
      }

      if (provider === "SQUARE") {
        const owner = ownerSynced;
        // Square ACH autopay is retired (portal ACH gated off). Do not create new charges.
        if (hasLegacySquareAchBankOnFile(tenant) && !tenant.squareCardId?.trim()) {
          results.push({
            invoiceId: inv.id,
            ok: false,
            provider: "SQUARE",
            error:
              "Square bank (ACH) autopay is retired. Renter must re-enroll with a Square card under Payments.",
          });
          continue;
        }
        if (!owner.acceptSquarePayments || !owner.squareAccessToken || !owner.squareLocationId) {
          throw new Error("Owner Square is not configured");
        }
        if (!tenant.squareCardId) {
          throw new Error("Tenant does not have a saved Square card on file");
        }

        const tokenResult = await ensureSquareAccessToken(owner);
        if (!tokenResult.ok) {
          results.push({
            invoiceId: inv.id,
            ok: false,
            provider: "SQUARE",
            error: tokenResult.needsReconnect
              ? "Square authorization expired. Owner must reconnect Square under Settings → Providers."
              : tokenResult.error,
          });
          continue;
        }
        const squareAccessToken = tokenResult.accessToken;

        const reusableSquare = await prisma.payment.findFirst({
          where: {
            invoiceId: inv.id,
            recordStatus: "PENDING",
            stripePaymentIntentId: null,
            squarePaymentId: null,
          },
          orderBy: { createdAt: "desc" },
          select: { id: true },
        });
        const payment =
          reusableSquare ??
          (await prisma.payment.create({
            data: {
              tenantId: tenant.id,
              invoiceId: inv.id,
              amount: autopayBreakdown.total,
              method: "CARD",
              recordStatus: "PENDING",
              receiptCode: createReceiptCode(),
              note:
                autopayBreakdown.fee > 0
                  ? `Autopay (Square) · balance $${autopayBreakdown.baseSubtotal.toFixed(2)} + fee $${autopayBreakdown.fee.toFixed(2)}`
                  : "Autopay (Square) processing",
            },
            select: { id: true },
          }));

        const cents = Math.round(autopayBreakdown.total * 100);
        const squareBase = squareConnectBaseUrl(owner.squareApplicationId);
        const { res, data } = await squareFetch(squareBase, squareAccessToken, "/v2/payments", {
          method: "POST",
          body: JSON.stringify({
            idempotency_key: createSquareIdempotencyKey("autopay", payment.id),
            source_id: tenant.squareCardId,
            location_id: owner.squareLocationId,
            amount_money: { amount: cents, currency: squarePaymentCurrency(owner.currency) },
            autocomplete: true,
            reference_id: createSquareReferenceId(payment.id),
            note: "nxrent invoice autopay",
          }),
        });

        if (!res.ok) {
          await prisma.payment.update({
            where: { id: payment.id },
            data: {
              recordStatus: "FAILED",
              note: data?.errors?.[0]?.detail || "Autopay (Square) failed",
              recoveryReason: "FAILED",
              recoveryStage: 0,
              recoveryNextAt: recoveryNextAtAfterStage(0),
            },
          });
          throw new Error(data?.errors?.[0]?.detail || "Square payment failed");
        }

        const squarePaymentId = String(data?.payment?.id || "");
        const status = String(data?.payment?.status || "").toUpperCase();
        const isCompleted = status === "COMPLETED";
        const isPending = status === "PENDING";

        await prisma.payment.update({
          where: { id: payment.id },
          data: {
            squarePaymentId: squarePaymentId || undefined,
            squareStatus: status || undefined,
            recordStatus: isCompleted ? "CONFIRMED" : isPending ? "PENDING" : "FAILED",
            settledAt: isCompleted ? new Date() : undefined,
            ...(!isCompleted && !isPending
              ? {
                  recoveryReason: "FAILED" as const,
                  recoveryStage: 0,
                  recoveryNextAt: recoveryNextAtAfterStage(0),
                }
              : {}),
            note: isCompleted
              ? autopayBreakdown.fee > 0
                ? `Autopay (Square) settled · balance $${autopayBreakdown.baseSubtotal.toFixed(2)} + fee $${autopayBreakdown.fee.toFixed(2)}`
                : "Autopay (Square) settled"
              : isPending
                ? "Autopay (Square) processing"
                : "Autopay (Square) failed",
          },
        });

        if (isCompleted) {
          await prisma.invoice.update({
            where: { id: inv.id },
            data: { status: "PAID", paidAt: new Date() },
          });
          void notifyPaymentSettledSideEffects({
            invoiceId: inv.id,
            tenantId: tenant.id,
            amount: autopayBreakdown.total,
            method: "Square (autopay)",
            ownerIdHint: owner.id,
          }).catch(() => {});
        }

        results.push({ invoiceId: inv.id, ok: true, provider: "SQUARE" });
        continue;
      }

      results.push({ invoiceId: inv.id, ok: false, error: "Unsupported provider" });
    } catch (e: unknown) {
      results.push({
        invoiceId: inv.id,
        ok: false,
        provider: provider || undefined,
        error: e instanceof Error ? e.message : "Autopay failed",
      });
    } finally {
      if (releaseLease) {
        await releaseAutopayLease(inv.id).catch((error) => {
          console.error("[cron autopay] lease release", inv.id, error);
        });
      }
    }
  }

  return {
    ok: true,
    processed: results.length,
    results,
  };
}
