import { closureDeletionAllowed } from "@/lib/customer-eligibility-policy";

export type ClosureWorkflowState = { legalHold: boolean; cancellationConfirmedAt: Date | null; credentialsRevokedAt: Date | null; financialArchivedAt: Date | null };
export function primaryOwnerMayClose(input: { actorId: string; actorRole: string; primaryOwnerId: string | null; confirmed: boolean; sensitiveAuthVerified: boolean }) {
  return input.actorRole === "OWNER" && input.primaryOwnerId === input.actorId && input.confirmed && input.sensitiveAuthVerified;
}

/** Production and tests share phase ordering. Each operation is durable and
 * idempotent; a restart rechecks persisted state, never assumes earlier success. */
export async function executePermanentClosureWorkflow(ports: {
  load: () => Promise<ClosureWorkflowState>;
  cancel: () => Promise<void>;
  needsLegalHold: () => Promise<boolean>;
  markHeld: () => Promise<void>;
  hasPendingPayments: () => Promise<boolean>;
  revoke: () => Promise<void>;
  archiveAndRecordManifest: () => Promise<void>;
  deleteFiles: () => Promise<void>;
  deleteContentAndVerify: () => Promise<void>;
}): Promise<"completed" | "held"> {
  let state = await ports.load();
  // A legal hold preserves data, not an unwanted recurring subscription.
  if (!state.cancellationConfirmedAt) await ports.cancel();
  state = await ports.load();
  if (state.legalHold || await ports.needsLegalHold()) { await ports.markHeld(); return "held"; }
  if (await ports.hasPendingPayments()) throw new Error("Pending payment reconciliation must complete before deletion");
  if (!state.credentialsRevokedAt) await ports.revoke();
  await ports.archiveAndRecordManifest();
  state = await ports.load();
  if (!closureDeletionAllowed(state)) throw new Error("Deletion prerequisites have not been verified");
  await ports.deleteFiles();
  state = await ports.load();
  if (!closureDeletionAllowed(state)) throw new Error("Deletion was held before content removal");
  await ports.deleteContentAndVerify();
  return "completed";
}
