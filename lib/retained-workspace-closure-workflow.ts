/** Production orchestration deliberately has no content-deletion capability. */
export async function executeRetainedWorkspaceClosure<T>(ports: {
  load: () => Promise<{ status: string }>;
  cancelAndVerify: () => Promise<void>;
  readBalances: () => Promise<T>;
  complete: (balances: T) => Promise<void>;
}) {
  const state = await ports.load();
  if (state.status !== "closure_pending") return;
  await ports.cancelAndVerify();
  const balances = await ports.readBalances();
  await ports.complete(balances);
}

/** Persist each recipient independently. A failure never resends a recipient
 * already recorded as successful. SMTP acknowledgement crashes are at-least-once. */
export async function deliverWorkspaceClosureMail(ports: {
  adminSent: boolean; ownerSent: boolean;
  sendAdmin: () => Promise<{ ok: boolean; error?: string }>;
  sendOwner: () => Promise<{ ok: boolean; error?: string }>;
  recordAdmin: () => Promise<void>; recordOwner: () => Promise<void>;
}) {
  const errors: string[] = [];
  for (const recipient of ["Admin", "Owner"] as const) {
    if (recipient === "Admin" ? ports.adminSent : ports.ownerSent) continue;
    try {
      const result = await (recipient === "Admin" ? ports.sendAdmin() : ports.sendOwner());
      if (result.ok) await (recipient === "Admin" ? ports.recordAdmin() : ports.recordOwner());
      else errors.push(result.error || `${recipient} delivery failed.`);
    } catch (error) { errors.push(`${recipient}: ${String(error)}`); }
  }
  return errors;
}
