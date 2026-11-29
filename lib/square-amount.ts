/** Extract Square payment amount in cents from webhook/sync payloads. */
export function extractSquareAmountCents(payload: Record<string, unknown>): number | null {
  const amountMoney = payload.amount_money ?? payload.amountMoney;
  if (amountMoney && typeof amountMoney === "object" && !Array.isArray(amountMoney)) {
    const amount = Number((amountMoney as Record<string, unknown>).amount);
    if (Number.isFinite(amount) && amount > 0) return Math.round(amount);
  }
  return null;
}

/** Extract cents from a Square order object when present. */
export function extractSquareOrderAmountCents(order: Record<string, unknown>): number | null {
  const totalMoney = order.total_money ?? order.totalMoney;
  if (totalMoney && typeof totalMoney === "object" && !Array.isArray(totalMoney)) {
    const amount = Number((totalMoney as Record<string, unknown>).amount);
    if (Number.isFinite(amount) && amount > 0) return Math.round(amount);
  }
  return null;
}
