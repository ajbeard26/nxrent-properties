import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { executePermanentClosureWorkflow, primaryOwnerMayClose, type ClosureWorkflowState } from "./workspace-closure-workflow";
import { introductoryPromotionBlocked, retainUntil, closureDeletionAllowed, FORMER_CUSTOMER_RETENTION_DAYS } from "./customer-eligibility-policy";
import { paidInvoiceRedeemsIntro } from "./customer-eligibility-policy";
import { squareRevocationConfirmed } from "./owner-provider-disconnect";
import { deleteClosureFiles, resolveClosureFile, closureStorageRoots } from "./owner-closure-files";

function workflow() {
  const now = new Date("2026-11-16T17:00:00Z");
  const state: ClosureWorkflowState = { legalHold: false, cancellationConfirmedAt: null, credentialsRevokedAt: null, financialArchivedAt: null };
  const calls: string[] = [];
  let completed = false;
  const ports = {
    load: async () => ({ ...state }),
    cancel: async () => { calls.push("provider_cancel_confirmed"); state.cancellationConfirmedAt = now; },
    needsLegalHold: async () => false,
    markHeld: async () => { calls.push("held"); state.legalHold = true; },
    hasPendingPayments: async () => false,
    revoke: async () => { calls.push("revoke_access_and_credentials"); state.credentialsRevokedAt = now; },
    archiveAndRecordManifest: async () => { calls.push("archive_financial_and_manifest"); state.financialArchivedAt = now; },
    deleteFiles: async () => { calls.push("delete_files"); },
    deleteContentAndVerify: async () => { calls.push("delete_content_verify"); completed = true; },
  };
  return { now, state, calls, ports, get completed() { return completed; } };
}

test("permanent closure verifies cancellation and archives finances before deleting content", async () => {
  const f = workflow();
  assert.equal(await executePermanentClosureWorkflow(f.ports), "completed");
  assert.deepEqual(f.calls, ["provider_cancel_confirmed", "revoke_access_and_credentials", "archive_financial_and_manifest", "delete_files", "delete_content_verify"]);
  assert.equal(f.completed, true);
});
test("provider cancellation failure leaves all content intact and never reports completion", async () => {
  const f = workflow();
  await assert.rejects(executePermanentClosureWorkflow({ ...f.ports, cancel: async () => { throw new Error("Provider timeout"); } }), /Provider timeout/);
  assert.equal(f.completed, false);
  assert.deepEqual(f.calls, []);
});
test("an API success without durable cancellation proof cannot authorize deletion", async () => {
  const f = workflow();
  await assert.rejects(executePermanentClosureWorkflow({ ...f.ports, cancel: async () => {} }), /prerequisites/);
  assert.equal(f.calls.includes("delete_files"), false);
});
test("restarts reuse verified cancellation and do not cancel again", async () => {
  const f = workflow();
  await assert.rejects(executePermanentClosureWorkflow({ ...f.ports, deleteFiles: async () => { throw new Error("Storage temporarily unavailable"); } }));
  assert.equal(f.completed, false);
  assert.equal(await executePermanentClosureWorkflow(f.ports), "completed");
  assert.equal(f.calls.filter((s) => s === "provider_cancel_confirmed").length, 1);
  assert.equal(f.calls.filter((s) => s === "revoke_access_and_credentials").length, 1);
});
test("legal hold preserves data while still stopping recurring billing", async () => {
  const f = workflow(); f.state.legalHold = true;
  assert.equal(await executePermanentClosureWorkflow(f.ports), "held");
  assert.deepEqual(f.calls, ["provider_cancel_confirmed", "held"]);
  assert.equal(f.completed, false);
});
test("an open dispute creates a hold before any destructive action", async () => {
  const f = workflow();
  assert.equal(await executePermanentClosureWorkflow({ ...f.ports, needsLegalHold: async () => true }), "held");
  assert.equal(f.state.legalHold, true);
  assert.equal(f.calls.includes("delete_files"), false);
});
test("pending renter payments stop deletion without charging or waiving anything", async () => {
  const f = workflow();
  await assert.rejects(executePermanentClosureWorkflow({ ...f.ports, hasPendingPayments: async () => true }), /Pending payment/);
  assert.deepEqual(f.calls, ["provider_cancel_confirmed"]);
});
test("financial archive failure never permits file deletion", async () => {
  const f = workflow();
  await assert.rejects(executePermanentClosureWorkflow({ ...f.ports, archiveAndRecordManifest: async () => { throw new Error("Archive DB failure"); } }));
  assert.equal(f.completed, false);
  assert.equal(f.calls.includes("delete_files"), false);
});
test("verification failure leaves job incomplete for a safe retry", async () => {
  const f = workflow();
  await assert.rejects(executePermanentClosureWorkflow({ ...f.ports, deleteContentAndVerify: async () => { throw new Error("Verification failed"); } }));
  assert.equal(f.completed, false);
});
test("non-owners and missing permanent-deletion consent cannot initiate closure", () => {
  const valid = { actorId: "u_owner", actorRole: "OWNER", primaryOwnerId: "u_owner", confirmed: true, sensitiveAuthVerified: true };
  assert.equal(primaryOwnerMayClose(valid), true);
  for (const bad of [{ actorRole: "TENANT" }, { actorRole: "ADMIN" }, { primaryOwnerId: "other_owner" }, { confirmed: false }, { sensitiveAuthVerified: false }]) assert.equal(primaryOwnerMayClose({ ...valid, ...bad }), false);
});
test("redeemed promotion remains blocked through closure and new workspace creation", () => {
  const now = new Date("2026-07-20T12:00:00Z");
  const record = { introRedeemedAt: new Date("2026-01-10T12:00:00Z"), exceptionUntil: null, expiresAt: retainUntil(now, FORMER_CUSTOMER_RETENTION_DAYS) };
  assert.equal(introductoryPromotionBlocked(record, now), true);
  assert.equal(introductoryPromotionBlocked({ ...record }, now), true);
  assert.ok(record.introRedeemedAt);
});
test("a customer who never redeemed is evaluated without a fabricated redemption", () => {
  assert.equal(introductoryPromotionBlocked({ introRedeemedAt: null, exceptionUntil: null, expiresAt: new Date("2028-01-01Z") }, new Date("2026-07-20Z")), false);
});
test("signup assignment, unpaid invoices and unrelated small discounts are not introductory redemption", () => {
  const paid = { foundingAssigned: true, paid: true, couponPercent: 50, discountAmount: 3300 };
  assert.equal(paidInvoiceRedeemsIntro(paid), true);
  for (const patch of [{ paid: false }, { foundingAssigned: false }, { couponPercent: 10 }, { discountAmount: 0 }]) assert.equal(paidInvoiceRedeemsIntro({ ...paid, ...patch }), false);
});
test("authorized exception expires without erasing original redemption evidence", () => {
  const record = { introRedeemedAt: new Date("2026-01-10Z"), exceptionUntil: new Date("2026-08-01Z"), expiresAt: new Date("2028-01-01Z") };
  assert.equal(introductoryPromotionBlocked(record, new Date("2026-07-20Z")), false);
  assert.equal(introductoryPromotionBlocked(record, new Date("2026-08-01Z")), true);
  assert.equal(record.introRedeemedAt.toISOString(), "2026-01-10T00:00:00.000Z");
});
test("eligibility evidence is bounded by retention instead of stored forever", () => {
  assert.equal(introductoryPromotionBlocked({ introRedeemedAt: new Date("2026-01-10Z"), exceptionUntil: null, expiresAt: new Date("2028-01-01Z") }, new Date("2028-01-01Z")), false);
});
test("ambiguous legacy evidence requires review without inventing a redemption", () => {
  const record = { introRedeemedAt: null, requiresReview: true, exceptionUntil: null, expiresAt: new Date("2028-01-01Z") };
  assert.equal(introductoryPromotionBlocked(record, new Date("2026-07-20Z")), true);
  assert.equal(record.introRedeemedAt, null);
});
test("deletion prerequisites are independently mandatory", () => {
  const ready = { legalHold: false, cancellationConfirmedAt: new Date(), credentialsRevokedAt: new Date(), financialArchivedAt: new Date() };
  assert.equal(closureDeletionAllowed(ready), true);
  for (const change of [{ legalHold: true }, { cancellationConfirmedAt: null }, { credentialsRevokedAt: null }, { financialArchivedAt: null }]) assert.equal(closureDeletionAllowed({ ...ready, ...change }), false);
});
test("file removal is scoped, verified and idempotent; other workspaces survive", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "nxrent-closure-test-"));
  try {
    await fs.mkdir(path.join(root, "closed-owner", "docs"), { recursive: true });
    await fs.mkdir(path.join(root, "other-owner"));
    await fs.writeFile(path.join(root, "closed-owner", "docs", "private.txt"), "workspace file");
    await fs.writeFile(path.join(root, "other-owner", "keep.txt"), "unrelated workspace");
    const files = [{ root, relative: "closed-owner" }];
    await deleteClosureFiles(files, [root]);
    await deleteClosureFiles(files, [root]);
    await assert.rejects(fs.stat(path.join(root, "closed-owner")), { code: "ENOENT" });
    assert.equal(await fs.readFile(path.join(root, "other-owner", "keep.txt"), "utf8"), "unrelated workspace");
  } finally { assert.ok(path.basename(root).startsWith("nxrent-closure-test-")); await fs.rm(root, { recursive: true, force: true }); }
});
test("storage root deletion and path traversal are rejected before touching disk", () => {
  const root = path.resolve(os.tmpdir(), "nxrent-authorized-storage");
  for (const relative of ["", "..", path.join("..", "other-owner"), root]) assert.throws(() => resolveClosureFile({ root, relative }, [root]), /escapes/);
  assert.throws(() => resolveClosureFile({ root, relative: "closed-owner" }, []), /Unrecognized/);
});
test("all existing disk storage adapters are represented, including tenant root override", () => {
  const roots = closureStorageRoots(path.resolve(os.tmpdir(), "uploads"), path.resolve(os.tmpdir(), "app"));
  assert.equal(Object.keys(roots).length, 8);
  assert.equal(roots.tenant, path.resolve(os.tmpdir(), "uploads"));
  assert.ok(roots.messages.endsWith(path.join("private-uploads", "message-attachments")));
});
test("Square revocation can be retried safely but generic API failures are not accepted as success", () => {
  assert.equal(squareRevocationConfirmed(200, { success: true }), true);
  assert.equal(squareRevocationConfirmed(401, { errors: [{ code: "ACCESS_TOKEN_REVOKED" }] }), true);
  assert.equal(squareRevocationConfirmed(200, { success: false }), false);
  assert.equal(squareRevocationConfirmed(401, { errors: [{ code: "UNAUTHORIZED" }] }), false);
  assert.equal(squareRevocationConfirmed(500, { success: true }), false);
});
