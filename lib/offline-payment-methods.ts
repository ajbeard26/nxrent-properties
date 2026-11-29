export const OFFLINE_PAYMENT_METHODS = [
  { id: "ZELLE", label: "Zelle" },
  { id: "CASH_APP", label: "Cash App" },
  { id: "CASH", label: "Cash" },
  { id: "CHECK", label: "Check" },
  { id: "VENMO", label: "Venmo" },
  { id: "MANUAL", label: "Other" },
] as const;

export type OfflinePaymentMethod = (typeof OFFLINE_PAYMENT_METHODS)[number]["id"];

export const OFFLINE_PAYMENT_METHOD_IDS = new Set<string>(OFFLINE_PAYMENT_METHODS.map((method) => method.id));
