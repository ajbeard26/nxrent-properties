import type Stripe from "stripe";

type CurrencyAmount = {
  amount: number;
  currency: string;
};

type StripeConnectPayoutItem = {
  id: string;
  amountCents: number;
  currency: string;
  status: string;
  method: string;
  automatic: boolean;
  createdAt: string;
  arrivalAt: string;
  failureMessage: string | null;
};

export type StripeConnectPayoutSnapshot = {
  availableCents: number;
  pendingCents: number;
  currency: string;
  scheduleLabel: string;
  scheduleInterval: string;
  delayDays: number | null;
  recentPayouts: StripeConnectPayoutItem[];
};

export function sumCurrencyCents(entries: CurrencyAmount[], currency = "usd"): number {
  return entries
    .filter((entry) => entry.currency.toLowerCase() === currency.toLowerCase())
    .reduce((total, entry) => total + entry.amount, 0);
}

export function formatStripePayoutSchedule(
  schedule: { interval?: string | null; weekly_anchor?: string | null; monthly_anchor?: number | null } | null,
): string {
  const interval = schedule?.interval?.toLowerCase();
  if (interval === "daily") return "Automatic daily payouts";
  if (interval === "weekly") {
    const day = schedule?.weekly_anchor;
    return day ? `Automatic weekly payouts on ${day}` : "Automatic weekly payouts";
  }
  if (interval === "monthly") {
    return schedule?.monthly_anchor
      ? `Automatic monthly payouts on day ${schedule.monthly_anchor}`
      : "Automatic monthly payouts";
  }
  if (interval === "manual") return "Manual payouts";
  return "Stripe-managed payout schedule";
}

function stripeTimeToIso(seconds: number): string {
  return new Date(seconds * 1_000).toISOString();
}

export async function loadStripeConnectPayoutSnapshot(
  stripe: Stripe,
  accountId: string,
): Promise<StripeConnectPayoutSnapshot> {
  const [balance, payouts, account] = await Promise.all([
    stripe.balance.retrieve({}, { stripeAccount: accountId }),
    stripe.payouts.list({ limit: 8 }, { stripeAccount: accountId }),
    stripe.accounts.retrieve(accountId),
  ]);

  const schedule = account.settings?.payouts?.schedule ?? null;
  return {
    availableCents: sumCurrencyCents(balance.available, "usd"),
    pendingCents: sumCurrencyCents(balance.pending, "usd"),
    currency: "usd",
    scheduleLabel: formatStripePayoutSchedule(schedule),
    scheduleInterval: schedule?.interval ?? "unknown",
    delayDays: typeof schedule?.delay_days === "number" ? schedule.delay_days : null,
    recentPayouts: payouts.data.map((payout) => ({
      id: payout.id,
      amountCents: payout.amount,
      currency: payout.currency,
      status: payout.status,
      method: payout.method,
      automatic: payout.automatic,
      createdAt: stripeTimeToIso(payout.created),
      arrivalAt: stripeTimeToIso(payout.arrival_date),
      failureMessage: payout.failure_message,
    })),
  };
}
