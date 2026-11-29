/** Episode-level email/SMS dedupe. Does not imply a duplicate Stripe charge. */

export type HoldNoticeHistory = {
  lastHoldAt: Date | null;
  lastRestoreAt: Date | null;
};

/** True when a hold notice is already open for this workspace (no restore since last hold). */
export function hasOpenHoldNoticeEpisode(history: HoldNoticeHistory): boolean {
  if (!history.lastHoldAt) return false;
  if (!history.lastRestoreAt) return true;
  return history.lastRestoreAt.getTime() <= history.lastHoldAt.getTime();
}

export function holdNoticeDedupeKey(ownerId: string): string {
  return `owner_payment_hold:${ownerId.trim()}`;
}

export function planPaidDedupeKey(input: {
  stripeInvoiceId?: string | null;
  stripePaymentIntentId?: string | null;
  stripeCheckoutSessionId?: string | null;
  paymentId?: string | null;
}): string {
  const invoice = input.stripeInvoiceId?.trim();
  if (invoice) return `plan_paid:inv:${invoice}`;
  const intent = input.stripePaymentIntentId?.trim();
  if (intent) return `plan_paid:pi:${intent}`;
  const session = input.stripeCheckoutSessionId?.trim();
  if (session) return `plan_paid:cs:${session}`;
  const paymentId = input.paymentId?.trim();
  if (paymentId) return `plan_paid:pay:${paymentId}`;
  return "";
}

export type PlanPaymentIdentity = {
  id: string;
  stripeInvoiceId?: string | null;
  stripeCheckoutSessionId?: string | null;
  stripePaymentIntentId?: string | null;
};

/** Prefer invoice, then checkout session, then payment intent so one Stripe charge maps to one row. */
export function pickExistingPlanPayment<T extends PlanPaymentIdentity>(
  input: {
    stripeInvoiceId?: string | null;
    stripeCheckoutSessionId?: string | null;
    stripePaymentIntentId?: string | null;
  },
  rows: T[],
): T | null {
  const invoice = input.stripeInvoiceId?.trim() || "";
  const session = input.stripeCheckoutSessionId?.trim() || "";
  const intent = input.stripePaymentIntentId?.trim() || "";
  return (
    rows.find((row) => invoice && row.stripeInvoiceId === invoice) ??
    rows.find((row) => session && row.stripeCheckoutSessionId === session) ??
    rows.find((row) => intent && row.stripePaymentIntentId === intent) ??
    null
  );
}

export type RepeatEmailGroup<T extends { to: string; subject: string; type: string }> = {
  key: string;
  count: number;
  latest: T;
  items: T[];
};

/** Collapse consecutive identical messages so billing hold floods read as one thread. */
export function collapseRepeatedEmails<T extends { to: string; subject: string; type: string }>(
  rows: T[],
): RepeatEmailGroup<T>[] {
  const groups: RepeatEmailGroup<T>[] = [];
  for (const row of rows) {
    const key = `${row.type}\n${row.to}\n${row.subject}`;
    const last = groups[groups.length - 1];
    if (last && last.key === key) {
      last.items.push(row);
      last.count += 1;
      continue;
    }
    groups.push({ key, count: 1, latest: row, items: [row] });
  }
  return groups;
}

export type DuplicatePaymentCandidate = {
  ownerId: string;
  amountCents: number;
  leftId: string;
  rightId: string;
  leftPaidAt: string;
  rightPaidAt: string;
  leftSource: string;
  rightSource: string;
  leftStripeId: string | null;
  rightStripeId: string | null;
  minutesApart: number;
};

const REVIEW_WINDOW_MS = 2 * 60 * 60 * 1000;

/** Same workspace + amount within two hours, different processor ids — review only, not a confirmed double charge. */
export function findDuplicatePaymentCandidates(
  rows: Array<{
    id: string;
    ownerId: string;
    amountCents: number;
    paidAt: Date | string;
    source: string;
    stripeInvoiceId?: string | null;
    stripeCheckoutSessionId?: string | null;
    stripePaymentIntentId?: string | null;
  }>,
): DuplicatePaymentCandidate[] {
  const byOwner = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = byOwner.get(row.ownerId) ?? [];
    list.push(row);
    byOwner.set(row.ownerId, list);
  }

  const out: DuplicatePaymentCandidate[] = [];
  for (const [ownerId, list] of byOwner) {
    const sorted = [...list].sort(
      (a, b) => new Date(a.paidAt).getTime() - new Date(b.paidAt).getTime(),
    );
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = i + 1; j < sorted.length; j += 1) {
        const left = sorted[i];
        const right = sorted[j];
        if (left.amountCents !== right.amountCents) continue;
        const gap = new Date(right.paidAt).getTime() - new Date(left.paidAt).getTime();
        if (gap > REVIEW_WINDOW_MS) break;
        const leftPi = left.stripePaymentIntentId?.trim() || "";
        const rightPi = right.stripePaymentIntentId?.trim() || "";
        if (leftPi && rightPi && leftPi === rightPi) continue;
        out.push({
          ownerId,
          amountCents: left.amountCents,
          leftId: left.id,
          rightId: right.id,
          leftPaidAt: new Date(left.paidAt).toISOString(),
          rightPaidAt: new Date(right.paidAt).toISOString(),
          leftSource: left.source,
          rightSource: right.source,
          leftStripeId: left.stripeInvoiceId || left.stripeCheckoutSessionId || left.stripePaymentIntentId || null,
          rightStripeId: right.stripeInvoiceId || right.stripeCheckoutSessionId || right.stripePaymentIntentId || null,
          minutesApart: Math.round(gap / 60000),
        });
      }
    }
  }
  return out;
}
