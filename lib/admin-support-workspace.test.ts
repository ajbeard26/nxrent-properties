import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { legacyAiSupportDestination, resolveSupportSection, supportInboxEmptyState } from "./admin-support-workspace";
import { adminNavLeafActive, flattenAdminNavLeaves } from "./admin-nav";

describe("unified support navigation", () => {
  it("defaults to the inbox and validates supported sections", () => {
    assert.equal(resolveSupportSection(), "inbox");
    assert.equal(resolveSupportSection("unknown"), "inbox");
    for (const section of ["inbox", "ai", "knowledge", "settings"] as const) assert.equal(resolveSupportSection(section), section);
  });
  it("opens conversation deep links in AI without losing their identifier", () => {
    assert.equal(resolveSupportSection(undefined, "chat-123"), "ai");
    const destination = new URL(legacyAiSupportDestination({ conversation: "chat/a?b=1", q: "checkout" }), "https://nxrent.example");
    assert.equal(destination.pathname, "/admin/support");
    assert.equal(destination.searchParams.get("view"), "ai");
    assert.equal(destination.searchParams.get("conversation"), "chat/a?b=1");
    assert.equal(destination.searchParams.get("q"), "checkout");
  });
  it("preserves legacy settings and knowledge destinations", () => {
    assert.equal(new URL(legacyAiSupportDestination({ tab: "kb" }), "https://nxrent.example").searchParams.get("view"), "knowledge");
    assert.equal(new URL(legacyAiSupportDestination({ view: "settings" }), "https://nxrent.example").searchParams.get("view"), "settings");
  });
  it("has one Support sidebar entry for every support section", () => {
    assert.equal(flattenAdminNavLeaves().some((leaf) => leaf.href === "/admin/ai-support"), false);
    assert.deepEqual(flattenAdminNavLeaves().filter((leaf) => adminNavLeafActive("/admin/support?view=ai", leaf)).map((leaf) => leaf.href), ["/admin/support"]);
  });
});

describe("support inbox empty-state recovery", () => {
  it("offers resolved history when all twenty tickets are resolved", () => {
    const result = supportInboxEmptyState({ focus: "open", total: 20, active: 0, filtered: false });
    assert.equal(result.action, "resolved"); assert.equal(result.title, "You’re all caught up");
  });
  it("clears actual search filters rather than repeating the empty tab", () => {
    assert.equal(supportInboxEmptyState({ focus: "open", total: 20, active: 0, filtered: true }).action, "clear");
  });
  it("does not invent a ticket or action when support has no history", () => {
    assert.equal(supportInboxEmptyState({ focus: "open", total: 0, active: 0, filtered: false }).action, "none");
  });
  it("offers all history for an empty assignment/status queue", () => {
    assert.equal(supportInboxEmptyState({ focus: "mine", total: 20, active: 3, filtered: false }).action, "all");
  });
});
