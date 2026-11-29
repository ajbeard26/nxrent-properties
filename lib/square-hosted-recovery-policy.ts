export function squareOrderPaymentIds(order: Record<string, unknown>): string[] {
  const tenders = Array.isArray(order.tenders) ? order.tenders : [];
  return [...new Set(tenders.flatMap((tender) => {
    if (!tender || typeof tender !== "object") return [];
    const row = tender as Record<string, unknown>;
    const id = String(row.payment_id ?? row.paymentId ?? row.id ?? "").trim();
    return id ? [id] : [];
  }))];
}

/** An authorized card or a closed order alone is not proof of captured funds. */
export function verifiedSquareHostedPayment(input: {
  payment: Record<string, unknown>; paymentId: string; orderId: string; locationId: string; currency: string;
}) {
  const p = input.payment;
  const location = String(p.location_id ?? p.locationId ?? "");
  const order = String(p.order_id ?? p.orderId ?? "");
  const money = p.amount_money ?? p.amountMoney;
  const currency = money && typeof money === "object" ? String((money as Record<string, unknown>).currency ?? "") : "";
  if (!input.locationId || p.id !== input.paymentId || order !== input.orderId || location !== input.locationId || currency.toUpperCase() !== input.currency.toUpperCase()) throw new Error("Square payment identity, location, or currency does not match this workspace checkout.");
  return String(p.status ?? "").toUpperCase() === "COMPLETED";
}
