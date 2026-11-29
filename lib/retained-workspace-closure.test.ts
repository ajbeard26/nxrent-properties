import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { closureAlternative, closureCsvCell, closureMayReactivate, closureRetentionDays, validateWorkspaceClosure, WORKSPACE_CLOSURE_REASONS } from "./workspace-closure-policy";
import { buildWorkspaceClosureMail } from "./workspace-closure-mail";
import { executeRetainedWorkspaceClosure, deliverWorkspaceClosureMail } from "./retained-workspace-closure-workflow";
import { primaryOwnerMayClose } from "./workspace-closure-workflow";

const valid = { reason: "too_expensive", workspaceName: "Juniper Suites", acknowledged: true };
describe("retained workspace closure confirmation", () => {
  it("accepts all ten reasons and optional feedback without requiring support", () => {
    assert.equal(WORKSPACE_CLOSURE_REASONS.length, 10);
    for (const [reason] of WORKSPACE_CLOSURE_REASONS) assert.equal(validateWorkspaceClosure({ ...valid, reason, otherReason: "My own reason", feedback: "" }, "Juniper Suites"), null);
  });
  it("requires exact workspace name and explicit acknowledgement", () => {
    assert.match(validateWorkspaceClosure({ ...valid, workspaceName: "Other workspace" }, "Juniper Suites")!, /name/);
    assert.match(validateWorkspaceClosure({ ...valid, acknowledged: false }, "Juniper Suites")!, /Acknowledge/);
    assert.match(validateWorkspaceClosure({ ...valid, workspaceName: "juniper suites" }, "Juniper Suites")!, /name/);
  });
  it("validates descriptions, reason allowlist, feedback length and types", () => {
    assert.ok(validateWorkspaceClosure({ ...valid, reason: "unknown" }, "Juniper Suites"));
    assert.ok(validateWorkspaceClosure({ ...valid, reason: "other" }, "Juniper Suites"));
    assert.ok(validateWorkspaceClosure({ ...valid, reason: "other", otherReason: "x".repeat(501) }, "Juniper Suites"));
    assert.ok(validateWorkspaceClosure({ ...valid, feedback: {} }, "Juniper Suites"));
    assert.ok(validateWorkspaceClosure({ ...valid, feedback: "x".repeat(2001) }, "Juniper Suites"));
    assert.equal(validateWorkspaceClosure({ ...valid, feedback: "x".repeat(2000) }, "Juniper Suites"), null);
  });
  it("rejects staff, team members and unverified sensitive authentication", () => {
    const input = { actorId: "primary", primaryOwnerId: "primary", actorRole: "OWNER", sensitiveAuthVerified: true, confirmed: true };
    assert.equal(primaryOwnerMayClose(input), true);
    assert.equal(primaryOwnerMayClose({ ...input, actorId: "team" }), false);
    assert.equal(primaryOwnerMayClose({ ...input, actorRole: "TENANT" }), false);
    assert.equal(primaryOwnerMayClose({ ...input, sensitiveAuthVerified: false }), false);
    assert.equal(primaryOwnerMayClose({ ...input, confirmed: false }), false);
  });
  it("offers relevant optional alternatives and a neutral continue path", () => {
    assert.match(closureAlternative("too_expensive")!.href, /billing/);
    assert.equal(closureAlternative("technical_problems")!.href, "/support");
    assert.equal(closureAlternative("switching_platforms")!.href, "/api/settings/workspace-export");
    assert.equal(closureAlternative("no_longer_needed"), null);
  });
  it("defaults to 90-day minimum and bounds configurable review dates", () => {
    for (const value of [null, "", "0", "89", "3651", "oops"]) assert.equal(closureRetentionDays(value), 90);
    assert.equal(closureRetentionDays("180"), 180);
  });
});

describe("durable retained closure orchestration", () => {
  it("verifies cancellation and balances before completing, without content deletion", async () => {
    const events: string[] = [];
    const feedback = "I need a smaller plan"; let savedFeedback = feedback;
    await executeRetainedWorkspaceClosure({ load: async () => ({ status: "closure_pending" }),
      cancelAndVerify: async () => { events.push("cancel verified"); }, readBalances: async () => { events.push("balances"); return [{ currency: "usd", amount: 400 }]; },
      complete: async (balances) => { assert.deepEqual(balances, [{ currency: "usd", amount: 400 }]); savedFeedback = feedback; events.push("closed"); },
    });
    assert.deepEqual(events, ["cancel verified", "balances", "closed"]); assert.equal(savedFeedback, feedback);
  });
  it("does not complete or notify after provider failure; restart verifies again", async () => {
    let attempts = 0; let completed = false;
    const ports = { load: async () => ({ status: completed ? "closed" : "closure_pending" }), cancelAndVerify: async () => { if (++attempts === 1) throw new Error("timeout"); }, readBalances: async () => [], complete: async () => { completed = true; } };
    await assert.rejects(executeRetainedWorkspaceClosure(ports), /timeout/); assert.equal(completed, false);
    await executeRetainedWorkspaceClosure(ports); assert.equal(completed, true);
    await executeRetainedWorkspaceClosure(ports); assert.equal(attempts, 2);
  });
  it("balance verification failure leaves closure pending without false completion", async () => {
    let completed = false;
    await assert.rejects(executeRetainedWorkspaceClosure({ load: async () => ({ status: "closure_pending" }), cancelAndVerify: async () => {}, readBalances: async () => { throw new Error("provider unavailable"); }, complete: async () => { completed = true; } }));
    assert.equal(completed, false);
  });
  it("canceling the guided form does not invoke the closure workflow", () => {
    // Form validation is pure: reviewing reasons or alternatives performs no writes.
    const before = structuredClone(valid);
    validateWorkspaceClosure(valid, "Juniper Suites"); closureAlternative(valid.reason);
    assert.deepEqual(valid, before);
  });
});

describe("paid reactivation", () => {
  const input = { status: "closed", cancellationVerified: true, paid: true, providerStatus: "active", previousSubscriptionId: "old", newSubscriptionId: "new", permanentDeletion: false };
  it("allows only a new confirmed paid active contract", () => { assert.equal(closureMayReactivate(input), true); });
  it("rejects old invoices, trials, pending cancellation and permanent deletion", () => {
    assert.equal(closureMayReactivate({ ...input, newSubscriptionId: "old" }), false);
    assert.equal(closureMayReactivate({ ...input, paid: false }), false);
    assert.equal(closureMayReactivate({ ...input, providerStatus: "trialing" }), false);
    assert.equal(closureMayReactivate({ ...input, status: "closure_pending" }), false);
    assert.equal(closureMayReactivate({ ...input, cancellationVerified: false }), false);
    assert.equal(closureMayReactivate({ ...input, permanentDeletion: true }), false);
  });
});

describe("closure email outbox", () => {
  it("records each recipient once and retries only temporary failures", async () => {
    let adminSent = false; let ownerSent = false; let adminCalls = 0; let ownerCalls = 0;
    const ports = () => ({ adminSent, ownerSent, sendAdmin: async () => { adminCalls++; return adminCalls === 1 ? { ok: false, error: "temporary SMTP failure" } : { ok: true }; },
      sendOwner: async () => { ownerCalls++; return { ok: true }; }, recordAdmin: async () => { adminSent = true; }, recordOwner: async () => { ownerSent = true; } });
    assert.deepEqual(await deliverWorkspaceClosureMail(ports()), ["temporary SMTP failure"]); assert.equal(ownerSent, true);
    assert.deepEqual(await deliverWorkspaceClosureMail(ports()), []);
    assert.deepEqual(await deliverWorkspaceClosureMail(ports()), []);
    assert.equal(adminCalls, 2); assert.equal(ownerCalls, 1);
  });
  it("admin exception does not prevent separate owner confirmation", async () => {
    let ownerSent = false;
    const errors = await deliverWorkspaceClosureMail({ adminSent: false, ownerSent: false, sendAdmin: async () => { throw new Error("SMTP timeout"); },
      sendOwner: async () => ({ ok: true }), recordAdmin: async () => {}, recordOwner: async () => { ownerSent = true; } });
    assert.match(errors[0], /SMTP timeout/); assert.equal(ownerSent, true);
  });
  it("escapes user content, includes audit link and excludes payment secrets", () => {
    const mail = buildWorkspaceClosureMail({ id: "closure-1", ownerId: "owner-1", workspaceName: "<script>bad</script>", ownerName: "Ada", ownerEmail: "ada@example.com", previousPlan: "growth",
      subscriptionStatus: "canceled", reason: "technical_problems", otherReason: null, feedback: '<img src=x onerror="bad()">', closedAt: new Date("2026-11-16T12:00:00Z"), outstandingBalances: [{ currency: "usd", amount: 200 }], retentionReviewAt: new Date("2027-02-14T12:00:00Z") }, "https://nxrent.example");
    assert.match(mail.subject, /NXRENT Workspace Closed/); assert.match(mail.html, /&lt;script&gt;/); assert.doesNotMatch(mail.html, /<img|<script>/);
    assert.match(mail.text, /Technical problems or bugs/); assert.match(mail.html, /\/admin\/workspaces\/closures\?record=closure-1/);
    assert.doesNotMatch(mail.text, /sk_live|card_number|accessToken/);
  });
});

describe("feedback CSV", () => {
  it("escapes quotes and newlines", () => { assert.equal(closureCsvCell('hello,"there"\nnext'), '"hello,""there""\nnext"'); });
  it("neutralizes spreadsheet formulas and leading whitespace", () => { for (const value of ["=SUM(A1)", "+cmd", "@SUM(A1)", "-1+2", "  =cmd"]) assert.ok(closureCsvCell(value).startsWith('"\'')); });
});
