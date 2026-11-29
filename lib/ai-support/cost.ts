/** Rough gpt-4o-mini list pricing (USD per 1M tokens) for app estimates only. */
const INPUT_PER_M = 0.15;
const OUTPUT_PER_M = 0.6;

export function estimateCostCents(tokensIn: number, tokensOut: number): number {
  const usd = (tokensIn / 1_000_000) * INPUT_PER_M + (tokensOut / 1_000_000) * OUTPUT_PER_M;
  return Math.max(0, Math.ceil(usd * 100));
}
