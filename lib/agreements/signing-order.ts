const AGREEMENT_SIGNING_ORDERS = ["parallel", "renter_first", "owner_first"] as const;
export type AgreementSigningOrder = (typeof AGREEMENT_SIGNING_ORDERS)[number];

export function parseAgreementSigningOrder(raw: unknown): AgreementSigningOrder {
  const v = String(raw ?? "parallel").trim().toLowerCase();
  if ((AGREEMENT_SIGNING_ORDERS as readonly string[]).includes(v)) {
    return v as AgreementSigningOrder;
  }
  return "parallel";
}

/** 1-based signOrder for renter / owner given the envelope mode. */
export function signOrdersForMode(mode: AgreementSigningOrder): { renter: number; owner: number } {
  switch (mode) {
    case "renter_first":
      return { renter: 1, owner: 2 };
    case "owner_first":
      return { renter: 2, owner: 1 };
    default:
      return { renter: 1, owner: 1 };
  }
}
