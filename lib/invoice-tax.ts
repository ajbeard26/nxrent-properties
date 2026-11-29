/** Owner invoice tax (GST/HST / sales tax) helpers for renter invoices. */

type InvoiceTaxInput = {
  invoiceTaxRate?: number | null;
  invoiceTaxLabel?: string | null;
};

type InvoiceTaxBreakdown = {
  rentSubtotal: number;
  taxRate: number;
  taxAmount: number;
  taxLabel: string | null;
  /** Grand total charged (rent + tax). */
  amount: number;
};

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Normalize stored rate: accepts 0–100 percent or 0–1 fraction. Returns percent (e.g. 13). */
export function normalizeInvoiceTaxRatePercent(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  // Values ≤ 1 are treated as fractions (0.13 → 13%).
  const pct = n > 0 && n <= 1 ? n * 100 : n;
  return Math.min(100, Math.max(0, Math.round(pct * 1000) / 1000));
}

export function normalizeInvoiceTaxLabel(raw: unknown): string | null {
  if (raw == null) return null;
  const s = String(raw).trim().slice(0, 64);
  return s || null;
}

/**
 * Apply owner tax settings to a pre-tax rent subtotal.
 * When rate is 0, returns all-in legacy shape (rentSubtotal null, taxAmount 0).
 */
export function applyInvoiceTax(rentSubtotalRaw: number, owner: InvoiceTaxInput): InvoiceTaxBreakdown {
  const rentSubtotal = roundMoney(Math.max(0, rentSubtotalRaw));
  const taxRate = normalizeInvoiceTaxRatePercent(owner.invoiceTaxRate);
  if (taxRate <= 0 || rentSubtotal <= 0) {
    return {
      rentSubtotal: rentSubtotal,
      taxRate: 0,
      taxAmount: 0,
      taxLabel: null,
      amount: rentSubtotal,
    };
  }
  const taxAmount = roundMoney((rentSubtotal * taxRate) / 100);
  const taxLabel =
    normalizeInvoiceTaxLabel(owner.invoiceTaxLabel) ||
    (taxRate > 0 ? "Tax" : null);
  return {
    rentSubtotal,
    taxRate,
    taxAmount,
    taxLabel,
    amount: roundMoney(rentSubtotal + taxAmount),
  };
}

/** Prisma create/update fields for taxed invoices. Legacy (no tax): omit rentSubtotal. */
export function invoiceTaxCreateFields(breakdown: InvoiceTaxBreakdown): {
  amount: number;
  rentSubtotal: number | null;
  taxRate: number;
  taxAmount: number;
  taxLabel: string | null;
} {
  if (breakdown.taxRate <= 0 || breakdown.taxAmount <= 0) {
    return {
      amount: breakdown.amount,
      rentSubtotal: null,
      taxRate: 0,
      taxAmount: 0,
      taxLabel: null,
    };
  }
  return {
    amount: breakdown.amount,
    rentSubtotal: breakdown.rentSubtotal,
    taxRate: breakdown.taxRate,
    taxAmount: breakdown.taxAmount,
    taxLabel: breakdown.taxLabel,
  };
}
