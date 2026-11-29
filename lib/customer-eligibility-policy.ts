export const FORMER_CUSTOMER_RETENTION_DAYS = 730;
export const CLOSURE_FEEDBACK_RETENTION_DAYS = 365;
export const FINANCIAL_RETENTION_DAYS = 2557; // operational default: seven years; review per jurisdiction
export function retainUntil(now: Date, days: number) { return new Date(now.getTime() + days * 86_400_000); }
export function introductoryPromotionBlocked(input: { introRedeemedAt: Date | null; requiresReview?: boolean; exceptionUntil: Date | null; expiresAt: Date } | null, now: Date): boolean {
  return !!input && input.expiresAt > now && (!!input.introRedeemedAt || !!input.requiresReview) && !(input.exceptionUntil && input.exceptionUntil > now);
}
export function closureDeletionAllowed(input: { legalHold: boolean; cancellationConfirmedAt: Date | null; credentialsRevokedAt: Date | null; financialArchivedAt: Date | null }): boolean {
  return !input.legalHold && !!input.cancellationConfirmedAt && !!input.credentialsRevokedAt && !!input.financialArchivedAt;
}

export function paidInvoiceRedeemsIntro(input: { foundingAssigned: boolean; paid: boolean; couponPercent: number; discountAmount: number }): boolean {
  return input.foundingAssigned && input.paid && input.couponPercent >= 50 && input.discountAmount > 0;
}
