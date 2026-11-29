/**
 * Balance from ledger history.
 * CHARGE and ADJUSTMENT add to amount owed; PAYMENT reduces it.
 * Positive = tenant owes; negative = credit.
 */
export function balanceFromLedgerEntries(
  entries: Array<{ type: string; amountCents: number }>,
): number {
  let balance = 0;
  for (const entry of entries) {
    if (entry.type === "PAYMENT") {
      balance -= Math.abs(entry.amountCents);
    } else {
      balance += entry.amountCents;
    }
  }
  return balance;
}
