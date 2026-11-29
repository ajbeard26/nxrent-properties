import type { Prisma } from "@/generated/prisma/client";

export const PAYMENT_RAILS_EXCEPTION_LIMIT = 50;

export const liveOwnerWhere = { closureRequestedAt: null } as const;

/** Same predicates as admin Stripe readiness counts — kept pure for Wave 3 tests. */
export function squareNeedsReconnectWhere(
  now: Date = new Date(),
): Prisma.SalonOwnerWhereInput {
  return {
    ...liveOwnerWhere,
    acceptSquarePayments: true,
    squareViaOAuthConnect: true,
    squareAccessToken: { not: null },
    OR: [{ squareRefreshToken: null }, { squareTokenExpiresAt: { lt: now } }],
  };
}

export function stripeWebhookMissingWhere(): Prisma.SalonOwnerWhereInput {
  return {
    ...liveOwnerWhere,
    acceptStripePayments: true,
    stripeSecretKey: { not: null },
    OR: [{ stripeWebhookSecret: null }, { stripeWebhookSecret: "" }],
  };
}

export function legacySquareAchTenantWhere(): Prisma.TenantWhereInput {
  return {
    paymentProvider: "SQUARE",
    paymentMethod: "ACH",
    squareBankAuthToken: { not: null },
    squareBankAccountId: { not: null },
    location: { owner: liveOwnerWhere },
  };
}

/** True when stored next-charge day is off the owner anniversary (Credits repair flag). */
export function ownerSubscriptionAnchorNeedsRepair(input: {
  createdAt: Date;
  nextChargeAt: Date | null;
  alignedNextChargeAt: Date | null;
}): boolean {
  if (!input.nextChargeAt || !input.alignedNextChargeAt) return false;
  return input.alignedNextChargeAt.getTime() !== input.nextChargeAt.getTime();
}

/** Ops-safe email mask — never return the full address in exception lists. */
export function maskOpsEmail(email: string | null | undefined): string {
  const raw = String(email ?? "").trim().toLowerCase();
  if (!raw || !raw.includes("@")) return "—";
  const [local, domain] = raw.split("@");
  if (!local || !domain) return "—";
  const head = local.slice(0, 1) || "*";
  return `${head}***@${domain}`;
}

export function parseProviderEventStatus(raw: string | null): "failed" | "processing" | "processed" {
  const s = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (s === "processing" || s === "processed") return s;
  return "failed";
}

export function parseProviderFilter(raw: string | null): "stripe" | "square" | null {
  const s = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (s === "stripe" || s === "square") return s;
  return null;
}
