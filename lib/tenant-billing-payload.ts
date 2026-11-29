import { LEASE_TEMPLATE_KEYS, normalizeChargeDays, type LeaseTemplateKey } from "@/lib/lease-templates";

export function parseChargeDaysPayload(body: Record<string, unknown>): string | null {
  if (Array.isArray(body.billingChargeDays)) {
    const json = JSON.stringify(body.billingChargeDays);
    const normalized = normalizeChargeDays(json);
    return normalized.length ? JSON.stringify(normalized) : null;
  }
  if (typeof body.billingMonthlyChargeDays === "string") {
    const normalized = normalizeChargeDays(body.billingMonthlyChargeDays);
    return normalized.length ? JSON.stringify(normalized) : null;
  }
  return null;
}

/** Charge days, schedule notes, credits, lease template overrides — Growth+. */
export function growthOnlyBillingPayloadPresent(body: Record<string, unknown>): boolean {
  return (
    body.billingChargeDays !== undefined ||
    body.billingMonthlyChargeDays !== undefined ||
    body.followAutoLateFeePolicy !== undefined ||
    body.billingWorkScheduleNote !== undefined ||
    body.accountCreditBalance !== undefined ||
    body.leaseTemplateKey !== undefined
  );
}

/** Booth-day schedule toggles and calendar billing fields. */
export function scheduleBillingFieldsPayloadPresent(body: Record<string, unknown>): boolean {
  return (
    body.billingScheduleConfig !== undefined ||
    body.scheduleBillingEnabled !== undefined ||
    body.scheduleWorkdayMask !== undefined ||
    body.scheduleDayRate !== undefined ||
    body.scheduleWorkMode !== undefined ||
    body.scheduleRentIsPerDay !== undefined ||
    body.defaultInvoiceDueDays !== undefined ||
    body.billingWeeklyInvoiceWeekday !== undefined
  );
}

export function parseLeaseTemplateKey(body: Record<string, unknown>): string | null {
  if (body.leaseTemplateKey === null) return null;
  const lt = typeof body.leaseTemplateKey === "string" ? body.leaseTemplateKey.trim() : "";
  return LEASE_TEMPLATE_KEYS.includes(lt as LeaseTemplateKey) ? lt : null;
}
