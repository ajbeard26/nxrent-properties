import { formatCollectionMethod } from "@/lib/payment-options";

export type TenantAutopayFields = {
  autoPayEnabled: boolean;
  hasSavedPaymentMethod?: boolean | null;
  paymentMethod?: string | null;
  paymentLast4?: string | null;
  paymentProvider?: string | null;
};

export type TenantAutopayMethodKind = "off" | "card" | "ach" | "square" | "other" | "pending";

export type TenantAutopayDisplay = {
  enabled: boolean;
  methodKind: TenantAutopayMethodKind;
  /** Short badge on roster cards */
  badgeLabel: string;
  /** Profile panel title line */
  title: string;
  /** Profile panel helper copy */
  detail: string;
  /** One-line roster summary */
  rosterLine: string;
  /** Saved method is separate from autopay enrollment. */
  hasSavedMethod: boolean;
  savedMethodLabel: string;
  savedMethodDetail: string;
  /** Autopay enrollment never implies that a provider charge succeeded. */
  collectionNote: string;
};

export type RosterAutopayFilter = "all" | "manual" | "autopay" | "card" | "ach";

export function matchesRosterAutopayFilter(
  tenant: TenantAutopayFields,
  filter: RosterAutopayFilter,
): boolean {
  if (filter === "all") return true;
  const display = resolveTenantAutopayDisplay(tenant);
  if (filter === "manual") return !display.enabled;
  if (filter === "autopay") return display.enabled;
  if (filter === "card") return display.methodKind === "card" || display.methodKind === "square";
  if (filter === "ach") return display.methodKind === "ach";
  return true;
}

export function countRosterAutopayFilters(tenants: TenantAutopayFields[]): Record<RosterAutopayFilter, number> {
  let manual = 0;
  let autopay = 0;
  let card = 0;
  let ach = 0;
  for (const tenant of tenants) {
    const display = resolveTenantAutopayDisplay(tenant);
    if (!display.enabled) {
      manual += 1;
      continue;
    }
    autopay += 1;
    if (display.methodKind === "card" || display.methodKind === "square") card += 1;
    if (display.methodKind === "ach") ach += 1;
  }
  return {
    all: tenants.length,
    manual,
    autopay,
    card,
    ach,
  };
}

function normalizeLast4(last4: string | null | undefined): string | null {
  const raw = (last4 ?? "").replace(/\D/g, "");
  if (raw.length >= 4) return raw.slice(-4);
  return raw.length > 0 ? raw : null;
}

export function resolveTenantAutopayDisplay(tenant: TenantAutopayFields): TenantAutopayDisplay {
  const method = (tenant.paymentMethod ?? "").toUpperCase();
  const provider = (tenant.paymentProvider ?? "").toUpperCase();
  const last4 = normalizeLast4(tenant.paymentLast4);
  const masked = last4 ? ` ending ${last4}` : "";
  const shortMasked = last4 ? ` ····${last4}` : "";
  const providerLabel = provider === "SQUARE" ? "Square" : provider === "STRIPE" ? "Stripe" : "Payment provider";
  const explicitSavedMethod = Boolean(tenant.hasSavedPaymentMethod);
  const methodLooksSaved = ["ACH", "CARD", "SQUARE"].includes(method) || Boolean(last4);
  const hasSavedMethod = explicitSavedMethod || methodLooksSaved;

  let savedMethodLabel = "No saved payment method";
  let savedMethodDetail = "The renter can add a payment method securely in their portal.";
  if (hasSavedMethod && method === "ACH") {
    savedMethodLabel = `Bank account (ACH)${masked}`;
    savedMethodDetail = `Saved securely through ${providerLabel}.`;
  } else if (hasSavedMethod && (method === "CARD" || method === "SQUARE" || provider === "SQUARE")) {
    savedMethodLabel = `${provider === "SQUARE" || method === "SQUARE" ? "Square card" : "Card"}${masked}`;
    savedMethodDetail = `Saved securely through ${providerLabel}.`;
  } else if (hasSavedMethod) {
    const label = method && method !== "MANUAL" && method !== "CASH" ? formatCollectionMethod(method) : "Saved method";
    savedMethodLabel = `${label}${masked}`;
    savedMethodDetail = `Saved securely through ${providerLabel}.`;
  }

  if (!tenant.autoPayEnabled) {
    return {
      enabled: false,
      methodKind: "off",
      badgeLabel: "Manual pay",
      title: "Autopay not enrolled",
      detail: hasSavedMethod
        ? "A payment method is saved, but invoices are not charged automatically."
        : "Renter pays open invoices manually in the portal.",
      rosterLine: "Manual pay",
      hasSavedMethod,
      savedMethodLabel,
      savedMethodDetail,
      collectionNote: "No automatic collection is scheduled.",
    };
  }

  const collectionNote = "Enrollment schedules eligible invoices. A payment is complete only after provider confirmation.";

  if (method === "ACH") {
    return {
      enabled: true,
      methodKind: "ach",
      badgeLabel: `ACH${shortMasked}`,
      title: `Autopay · Bank (ACH)${masked}`,
      detail: "Open invoices are charged to this bank account on or after the due date.",
      rosterLine: `Autopay · ACH${shortMasked}`,
      hasSavedMethod,
      savedMethodLabel,
      savedMethodDetail,
      collectionNote,
    };
  }

  if (method === "CARD" || method === "SQUARE" || provider === "SQUARE") {
    const cardLabel = provider === "SQUARE" || method === "SQUARE" ? "Square card" : "Card";
    return {
      enabled: true,
      methodKind: provider === "SQUARE" || method === "SQUARE" ? "square" : "card",
      badgeLabel: `${cardLabel}${shortMasked}`,
      title: `Autopay · ${cardLabel}${masked}`,
      detail: "Open invoices are charged to this card on or after the due date.",
      rosterLine: `Autopay · ${cardLabel}${shortMasked}`,
      hasSavedMethod,
      savedMethodLabel,
      savedMethodDetail,
      collectionNote,
    };
  }

  if (method && method !== "MANUAL" && method !== "CASH") {
    const label = formatCollectionMethod(method);
    return {
      enabled: true,
      methodKind: "other",
      badgeLabel: `${label}${shortMasked}`,
      title: `Autopay · ${label}${masked}`,
      detail: `Autopay uses ${label.toLowerCase()}${masked}.`,
      rosterLine: `Autopay · ${label}${shortMasked}`,
      hasSavedMethod,
      savedMethodLabel,
      savedMethodDetail,
      collectionNote,
    };
  }

  if (hasSavedMethod) {
    return {
      enabled: true,
      methodKind: "other",
      badgeLabel: `Autopay${shortMasked}`,
      title: `Autopay · ${savedMethodLabel}`,
      detail: "Open invoices are charged to the saved method on or after the due date.",
      rosterLine: `Autopay · saved method${shortMasked}`,
      hasSavedMethod,
      savedMethodLabel,
      savedMethodDetail,
      collectionNote,
    };
  }

  return {
    enabled: true,
    methodKind: "pending",
    badgeLabel: "Autopay on",
    title: "Autopay on",
    detail: "Enrolled in autopay — waiting for the renter to save a card or bank account in the portal.",
    rosterLine: "Autopay · save method pending",
    hasSavedMethod: false,
    savedMethodLabel,
    savedMethodDetail,
    collectionNote: "No automatic charge can run until the renter saves an eligible payment method.",
  };
}
