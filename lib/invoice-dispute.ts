export const DISPUTE_EVIDENCE_ITEMS = [
  {
    key: "invoice_match",
    label: "Confirm the charge matches this invoice and renter",
  },
  {
    key: "lease",
    label: "Attach the signed lease or booth agreement",
  },
  {
    key: "receipt",
    label: "Attach the payment receipt or Stripe confirmation",
  },
  {
    key: "communications",
    label: "Attach renter emails or SMS about rent or access",
  },
  {
    key: "service_delivered",
    label: "Note suite access / service dates in Stripe evidence",
  },
  {
    key: "submitted",
    label: "Submit evidence in Stripe before the deadline",
  },
] as const;

type DisputeEvidenceKey = (typeof DISPUTE_EVIDENCE_ITEMS)[number]["key"];

export type DisputeEvidenceChecklist = Partial<Record<DisputeEvidenceKey, boolean>>;

const OPEN_STATUSES = new Set([
  "needs_response",
  "warning_needs_response",
  "under_review",
  "warning_under_review",
]);

const CLOSED_STATUSES = new Set([
  "won",
  "lost",
  "warning_closed",
  "charge_refunded",
]);

export function isOpenDisputeStatus(status: string | null | undefined): boolean {
  if (!status) return false;
  return OPEN_STATUSES.has(status);
}

export function isClosedDisputeStatus(status: string | null | undefined): boolean {
  if (!status) return false;
  return CLOSED_STATUSES.has(status);
}

export function stripeDisputeCaseUrl(disputeId: string | null | undefined): string | null {
  if (!disputeId || !/^du_[A-Za-z0-9]+$/.test(disputeId)) return null;
  return `https://dashboard.stripe.com/disputes/${disputeId}`;
}

export function normalizeDisputeEvidenceChecklist(raw: unknown): DisputeEvidenceChecklist {
  const out: DisputeEvidenceChecklist = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  const obj = raw as Record<string, unknown>;
  for (const item of DISPUTE_EVIDENCE_ITEMS) {
    if (obj[item.key] === true) out[item.key] = true;
    else if (obj[item.key] === false) out[item.key] = false;
  }
  return out;
}

export function mergeDisputeEvidenceChecklist(
  current: unknown,
  patch: unknown,
): DisputeEvidenceChecklist {
  const base = normalizeDisputeEvidenceChecklist(current);
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return base;
  const obj = patch as Record<string, unknown>;
  for (const item of DISPUTE_EVIDENCE_ITEMS) {
    if (obj[item.key] === true) base[item.key] = true;
    else if (obj[item.key] === false) base[item.key] = false;
  }
  return base;
}

export function disputeEvidenceProgress(checklist: DisputeEvidenceChecklist): {
  done: number;
  total: number;
} {
  const total = DISPUTE_EVIDENCE_ITEMS.length;
  const done = DISPUTE_EVIDENCE_ITEMS.filter((item) => checklist[item.key] === true).length;
  return { done, total };
}

export function formatDisputeReason(reason: string | null | undefined): string {
  if (!reason) return "Chargeback";
  return reason.replaceAll("_", " ");
}

export function formatDisputeStatus(status: string | null | undefined): string {
  if (!status) return "Unknown";
  return status.replaceAll("_", " ");
}
