/** Shared late-fee invoice markers and opt-out rules. */

export const LATE_FEE_NOTE_PREFIX = "Late fee applied to invoice ";

export function lateFeeMarkerForInvoice(invoiceId: string): string {
  return `${LATE_FEE_NOTE_PREFIX}${invoiceId}`;
}

export function parseLateFeeParentInvoiceId(note: string | null | undefined): string | null {
  if (!note) return null;
  const match = note.match(/^Late fee applied to invoice ([a-zA-Z0-9_-]+)/);
  return match?.[1] ?? null;
}

/** Tenant opt-out always wins. Invoice false opts out one invoice. */
export function invoiceFollowsAutoLateFee(
  invoiceFlag: boolean | null | undefined,
  tenantFlag: boolean | null | undefined,
): boolean {
  return (invoiceFlag ?? true) && (tenantFlag ?? true);
}

/** Voiding a late-fee invoice means the salon already removed it — do not recreate. */
export function lateFeeAlreadyWaived(
  fees: Array<{ status?: string | null }>,
): boolean {
  return fees.some((fee) => {
    const status = String(fee.status || "").toUpperCase();
    return status === "VOID" || status === "CANCELED" || status === "CANCELLED";
  });
}
