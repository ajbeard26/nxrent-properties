import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { clientIpFromRequest as requestClientIp } from "@/lib/client-ip";
import { recordOwnerWorkspaceAudit } from "@/lib/owner-workspace-audit";

/** Bump when cancel/refund disclosure copy changes in a material way. */
export const SAAS_BILLING_TERMS_VERSION = "2026-11-07";

export const SAAS_BILLING_TERMS_ANCHOR = "/terms#billing-cancellation";

/** Point-of-sale disclosure shown next to the click-to-agree checkbox. */
export const SAAS_BILLING_CANCEL_REFUND_BULLETS = [
  "Subscriptions renew automatically each billing period (monthly or annual) until you cancel renewals in Billing or the Stripe customer portal.",
  "Canceling renewals takes effect at the end of the current paid period — you keep access through that period.",
  "Fees for a started or paid billing period are owed in full. Mid-period cancel, close, or downgrade does not create a right to a prorated refund unless NXRENT agrees in writing.",
  "The 7-day trial is free. After trial, your selected plan and interval apply. Closing a workspace ends founding eligibility for that account email.",
] as const;

export type SaasBillingTermsAcceptanceMeta = {
  version: string;
  acceptedAt: string;
  source: string;
  ip: string | null;
  userAgent: string | null;
  plan?: string | null;
  interval?: string | null;
};

/** True when the owner has not click-agreed the current cancel/refund terms version. */
export function needsSaasBillingTermsAck(input: {
  saasBillingTermsAcceptedAt?: Date | string | null;
  saasBillingTermsVersion?: string | null;
}): boolean {
  if (!input.saasBillingTermsAcceptedAt) return true;
  return String(input.saasBillingTermsVersion || "").trim() !== SAAS_BILLING_TERMS_VERSION;
}

type Db = PrismaClient;

export function clientIpFromRequest(req: Request): string | null {
  const ip = requestClientIp(req);
  return ip && ip !== "unknown" ? ip.slice(0, 120) : null;
}

export function userAgentFromRequest(req: Request): string | null {
  const ua = req.headers.get("user-agent")?.trim();
  return ua ? ua.slice(0, 500) : null;
}

/**
 * Persist click-to-agree evidence for NXRENT SaaS plan checkout / signup.
 * Safe to call repeatedly — updates owner fields and appends an audit row.
 */
export async function recordSaasBillingTermsAcceptance(
  db: Db,
  input: {
    ownerId: string;
    actorUserId: string | null;
    source: string;
    ip?: string | null;
    userAgent?: string | null;
    plan?: string | null;
    interval?: string | null;
  },
): Promise<SaasBillingTermsAcceptanceMeta> {
  const acceptedAt = new Date();
  const meta: SaasBillingTermsAcceptanceMeta = {
    version: SAAS_BILLING_TERMS_VERSION,
    acceptedAt: acceptedAt.toISOString(),
    source: input.source.slice(0, 80),
    ip: input.ip ?? null,
    userAgent: input.userAgent ?? null,
    plan: input.plan ?? null,
    interval: input.interval ?? null,
  };

  await db.salonOwner.update({
    where: { id: input.ownerId },
    data: {
      saasBillingTermsAcceptedAt: acceptedAt,
      saasBillingTermsVersion: SAAS_BILLING_TERMS_VERSION,
    },
  });

  await recordOwnerWorkspaceAudit(db, {
    ownerId: input.ownerId,
    actorUserId: input.actorUserId,
    action: "saas_billing_terms_accepted",
    targetType: "SalonOwner",
    targetId: input.ownerId,
    meta: meta as unknown as Prisma.InputJsonValue,
  });

  return meta;
}
