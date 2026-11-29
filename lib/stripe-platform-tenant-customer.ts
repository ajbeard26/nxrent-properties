import type { PrismaClient } from "@/generated/prisma/client";
import Stripe from "stripe";

type EnsurePlatformTenantCustomerResult =
  | { ok: true; kind: "customer"; customerId: string }
  | { ok: true; kind: "skipped" }
  | { ok: false; error: string };

type EnsurePlatformStripeCustomerOptions = {
  /** Create a platform customer during data imports even when checkout is owner-direct. */
  force?: boolean;
};

/**
 * Creates a customer record on the platform Stripe account when required for
 * legacy payment history or an explicit import. New checkout remains owner-direct.
 */
export async function ensurePlatformStripeCustomerForTenant(
  db: PrismaClient,
  stripe: Stripe,
  tenantId: string,
  opts?: EnsurePlatformStripeCustomerOptions,
): Promise<EnsurePlatformTenantCustomerResult> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: {
      stripeCustomerId: true,
      name: true,
      email: true,
      location: { select: { ownerId: true, owner: { select: { paymentMode: true } } } },
    },
  });
  if (!tenant?.location?.owner) {
    return { ok: false, error: "Tenant or owner not found" };
  }
  if (!opts?.force && tenant.location.owner.paymentMode !== "PLATFORM_COLLECT") {
    return { ok: true, kind: "skipped" };
  }
  const existing = tenant.stripeCustomerId?.trim();
  if (existing) {
    return { ok: true, kind: "customer", customerId: existing };
  }

  const ownerId = tenant.location.ownerId;
  try {
    const customer = await stripe.customers.create({
      name: tenant.name?.trim() || undefined,
      email: tenant.email?.trim() || undefined,
      metadata: { tenantId, salonOwnerId: ownerId },
    });
    await db.tenant.update({
      where: { id: tenantId },
      data: { stripeCustomerId: customer.id },
    });
    return { ok: true, kind: "customer", customerId: customer.id };
  } catch (err) {
    if (err instanceof Stripe.errors.StripeError) {
      return { ok: false, error: err.message };
    }
    if (err instanceof Error) {
      return { ok: false, error: err.message };
    }
    return { ok: false, error: "Stripe customer creation failed" };
  }
}
