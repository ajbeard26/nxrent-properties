/** Shared lease agreement status for `/api/contracts/workspace` and clients. */

export type ContractRenterStatus = "signed" | "needsResign" | "pending" | "inactive";

/** True when the renter completed portal acknowledgment (not merely a leftover signature PNG). */
export function tenantHasLeaseAcknowledgment(input: {
  leaseAcknowledgedAt: Date | string | null | undefined;
  leaseSignatureData?: string | null | undefined;
  /** Set when APIs expose signature presence without returning the PNG payload. */
  hasLeaseSignature?: boolean;
}): boolean {
  return Boolean(input.leaseAcknowledgedAt);
}

export function resolveContractRenterStatus(input: {
  leaseAgreementsEnabled: boolean;
  hasLeaseDocument: boolean;
  leaseAcknowledgedAt: Date | string | null | undefined;
  leaseSignatureData: string | null | undefined;
}): ContractRenterStatus {
  if (!input.leaseAgreementsEnabled || !input.hasLeaseDocument) return "inactive";
  if (input.leaseAcknowledgedAt) return "signed";
  // Stale signature after require-resign / material rebuild → must re-acknowledge.
  if (input.leaseSignatureData?.trim()) return "needsResign";
  return "pending";
}
