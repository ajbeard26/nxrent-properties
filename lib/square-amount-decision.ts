import { paymentAmountMatchesProcessorCents } from "@/lib/payment-settlement-validation";

type SquareAmountDecision = "match" | "adjust" | "reject" | "unknown";

/**
 * Match within 1 cent. A small gap (up to $2 or 2%) can be recorded from the
 * processor and still settle. A larger gap leaves the invoice open.
 */
export function squareAmountDecision(amountUsd: number, processorCents: number | null | undefined): SquareAmountDecision {
  if (processorCents == null || !Number.isFinite(processorCents)) return "unknown";
  if (paymentAmountMatchesProcessorCents(amountUsd, processorCents)) return "match";
  const expected = Math.round(amountUsd * 100);
  const delta = Math.abs(expected - processorCents);
  const limit = Math.max(200, Math.round(Math.abs(expected) * 0.02));
  return delta <= limit ? "adjust" : "reject";
}
