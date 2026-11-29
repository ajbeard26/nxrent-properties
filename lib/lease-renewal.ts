import type { LeaseRenewalIntent } from "@/generated/prisma/client";

/** True when lease is still active and within the owner-configured alert window before end. */
export function tenantInLeaseRenewalWindow(opts: {
  leaseEndsAt: Date | null;
  alertDays: number;
}): boolean {
  const end = opts.leaseEndsAt;
  if (!end) return false;
  const now = new Date();
  const msUntil = end.getTime() - now.getTime();
  if (msUntil <= 0) return false;
  const daysUntil = msUntil / 86_400_000;
  return daysUntil <= Math.max(0, opts.alertDays);
}

export function tenantNeedsLeaseRenewalDecision(opts: {
  leaseEndsAt: Date | null;
  intent: LeaseRenewalIntent;
  alertDays: number;
}): boolean {
  return opts.intent === "NONE" && tenantInLeaseRenewalWindow(opts);
}

/** Renter portal nav / page — only when end date exists and renewal is active or already answered. */
export function tenantLeaseRenewalNavVisible(opts: {
  leaseEndsAt: Date | null;
  intent: LeaseRenewalIntent;
  alertDays: number;
}): boolean {
  if (!opts.leaseEndsAt) return false;
  if (opts.intent !== "NONE") return true;
  return tenantInLeaseRenewalWindow(opts);
}

export function leaseRenewalPayloadForApi(opts: {
  leaseEndsAt: Date | null;
  intent: LeaseRenewalIntent;
  alertDays: number;
}) {
  const alertDays = Math.max(0, opts.alertDays);
  return {
    needsDecision: tenantNeedsLeaseRenewalDecision({
      leaseEndsAt: opts.leaseEndsAt,
      intent: opts.intent,
      alertDays,
    }),
    intent: opts.intent,
    leaseEndsAt: opts.leaseEndsAt ? opts.leaseEndsAt.toISOString() : null,
    alertDays,
  };
}
