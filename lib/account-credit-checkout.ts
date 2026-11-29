/** Shared account-credit math for renter checkout and owner apply flows. */

export function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

export type AccountCreditUseMode = "none" | "all" | "custom";

export function parseAccountCreditAmountInput(raw: unknown): number | null {
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return roundMoney(n);
}

export function previewAccountCreditApplication(opts: {
  creditBalance: number;
  invoiceAmount: number;
  useCredit: boolean;
  customAmount: number | null;
}): { applied: number; remainingDue: number; remainingCredit: number } {
  const balance = Math.max(0, opts.creditBalance);
  const invoiceAmount = Math.max(0, opts.invoiceAmount);
  if (!opts.useCredit || balance <= 0 || invoiceAmount <= 0) {
    return { applied: 0, remainingDue: invoiceAmount, remainingCredit: balance };
  }
  const cap =
    opts.customAmount == null ? balance : Math.min(Math.max(0, opts.customAmount), balance);
  const applied = roundMoney(Math.min(cap, invoiceAmount));
  return {
    applied,
    remainingDue: roundMoney(Math.max(0, invoiceAmount - applied)),
    remainingCredit: roundMoney(Math.max(0, balance - applied)),
  };
}

/** Returns dollars to apply, or null when credit should not be used. */
export function resolveMaxCreditToApply(opts: {
  useAccountCredit: boolean;
  accountCreditAmount?: unknown;
  creditBalance: number;
  invoiceAmount: number;
}): number | null {
  if (!opts.useAccountCredit || opts.creditBalance <= 0 || opts.invoiceAmount <= 0) return null;
  const custom = parseAccountCreditAmountInput(opts.accountCreditAmount);
  const cap = custom == null ? opts.creditBalance : Math.min(custom, opts.creditBalance);
  const amount = roundMoney(Math.min(cap, opts.invoiceAmount));
  return amount > 0 ? amount : null;
}
