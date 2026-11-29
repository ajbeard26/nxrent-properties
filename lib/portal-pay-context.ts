import type { Prisma } from "@/generated/prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { assertTenantPortalApi } from "@/lib/owner-workspace-gate";
import { fetchTenantInvoiceBalanceDue } from "@/lib/invoice-balance";
import {
  limitPortalPayRequest,
  limitPortalPaySync,
  limitPortalPaymentsExport,
} from "@/lib/portal-pay-rate-limit";
import { getSessionUserLite } from "@/lib/session";
import { canAccessTenantPortal, tenantPortalDeniedResponse, tenantPortalUnauthenticatedResponse } from "@/lib/tenant-portal-access";
import { refreshOwnerStripeConnectForCheckout } from "@/lib/stripe-connect-owner-sync";
import { isCoiPortalPayBlocked, coiPortalPayBlockedMessage } from "@/lib/coi-insurance";
import { unsealOwnerPaymentSecrets } from "@/lib/owner-payment-secrets";

/** Owner fields required for checkout method gates (must match portal GET /api/portal). */
const portalCheckoutOwnerSelect = {
  selectedPlan: true,
  country: true,
  currency: true,
  paymentMode: true,
  acceptCashPayments: true,
  acceptSquarePayments: true,
  acceptStripePayments: true,
  acceptStripeAch: true,
  acceptSquareAch: true,
  stripePublishableKey: true,
  stripeSecretKey: true,
  stripeWebhookSecret: true,
  squareApplicationId: true,
  squareAccessToken: true,
  squareRefreshToken: true,
  squareTokenExpiresAt: true,
  squareViaOAuthConnect: true,
  squareLocationId: true,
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
} as const satisfies Prisma.SalonOwnerSelect;

export async function loadPortalCheckoutOwner(ownerId: string) {
  const ownerRow = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: portalCheckoutOwnerSelect,
  });
  if (!ownerRow) return null;
  const unsealed = unsealOwnerPaymentSecrets(ownerRow);
  return refreshOwnerStripeConnectForCheckout(prisma, ownerId, unsealed);
}

type PortalPayGate =
  | {
      ok: true;
      user: NonNullable<Awaited<ReturnType<typeof getSessionUserLite>>>;
      tenantId: string;
      tenantEmail: string | null;
    }
  | { ok: false; response: NextResponse };

/** Auth, workspace lock, and rate limit for renter pay endpoints. */
export async function gatePortalPayRequest(req: Request): Promise<PortalPayGate> {
  const user = await getSessionUserLite();
  if (!user) {
    return { ok: false, response: tenantPortalUnauthenticatedResponse() };
  }
  if (!canAccessTenantPortal(user) || !user.tenant) {
    return { ok: false, response: tenantPortalDeniedResponse() };
  }

  const lock = await assertTenantPortalApi(req, user);
  if (lock) return { ok: false, response: lock };

  const limited = await limitPortalPayRequest(req, user.id);
  if (limited) return { ok: false, response: limited };

  if (await isCoiPortalPayBlocked(user.tenant.id)) {
    return {
      ok: false,
      response: NextResponse.json({ error: coiPortalPayBlockedMessage(), code: "COI_REQUIRED" }, { status: 403 }),
    };
  }

  return { ok: true, user, tenantId: user.tenant.id, tenantEmail: user.tenant.email ?? null };
}

/** Auth, workspace lock, and lighter rate limit for post-checkout sync endpoints. */
export async function gatePortalPaySyncRequest(req: Request): Promise<PortalPayGate> {
  const user = await getSessionUserLite();
  if (!user) {
    return { ok: false, response: tenantPortalUnauthenticatedResponse() };
  }
  if (!canAccessTenantPortal(user) || !user.tenant) {
    return { ok: false, response: tenantPortalDeniedResponse() };
  }

  const lock = await assertTenantPortalApi(req, user);
  if (lock) return { ok: false, response: lock };

  const limited = await limitPortalPaySync(req, user.id);
  if (limited) return { ok: false, response: limited };

  return { ok: true, user, tenantId: user.tenant.id, tenantEmail: user.tenant.email ?? null };
}

/** Auth, workspace lock, and export rate limit for renter payment history CSV. */
export async function gatePortalPaymentsExportRequest(req: Request): Promise<PortalPayGate> {
  const user = await getSessionUserLite();
  if (!user) {
    return { ok: false, response: tenantPortalUnauthenticatedResponse() };
  }
  if (!canAccessTenantPortal(user) || !user.tenant) {
    return { ok: false, response: tenantPortalDeniedResponse() };
  }

  const lock = await assertTenantPortalApi(req, user);
  if (lock) return { ok: false, response: lock };

  const limited = await limitPortalPaymentsExport(req, user.id);
  if (limited) return { ok: false, response: limited };

  return { ok: true, user, tenantId: user.tenant.id, tenantEmail: user.tenant.email ?? null };
}

const openInvoiceSelect = {
  id: true,
  amount: true,
  billingPeriodKey: true,
} as const;

export async function loadOpenPortalInvoice(tenantId: string, invoiceId: string) {
  return prisma.invoice.findFirst({
    where: { id: invoiceId, tenantId, status: { in: ["PENDING", "OVERDUE"] } },
    select: openInvoiceSelect,
  });
}

export async function resolvePortalInvoiceBalanceDue(
  invoiceId: string,
  tenantId: string,
  fallbackAmount: number,
): Promise<number> {
  return (await fetchTenantInvoiceBalanceDue(prisma, invoiceId, tenantId)) ?? fallbackAmount;
}

export async function resolvePortalOwnerId(tenantId: string): Promise<string | null> {
  const row = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      location: { select: { ownerId: true } },
      suite: { select: { location: { select: { ownerId: true } } } },
    },
  });
  return row?.suite?.location?.ownerId ?? row?.location?.ownerId ?? null;
}

export async function runPortalCreditTransaction<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(fn, { isolationLevel: "Serializable" });
}
