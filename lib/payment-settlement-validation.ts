/** Compare stored payment amount (USD) to processor amount (cents). Allows 1-cent rounding tolerance. */
export function paymentAmountMatchesProcessorCents(amountUsd: number, processorCents: number): boolean {
  if (!Number.isFinite(amountUsd) || !Number.isFinite(processorCents)) return false;
  const expectedCents = Math.round(amountUsd * 100);
  return Math.abs(expectedCents - processorCents) <= 1;
}
