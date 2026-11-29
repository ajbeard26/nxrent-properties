import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { filterOwnerNavForPermissions, OWNER_WORKSPACE_NAV } from "@/lib/owner-nav";

describe("inbox nav permissions", () => {
  it("shows Inbox when messages.read is granted without maintenance.read", () => {
    const perms = new Set(["messages.read"]);
    const items = filterOwnerNavForPermissions(perms, OWNER_WORKSPACE_NAV);
    assert.equal(items.some((i) => i.href === "/messages"), true);
  });

  it("shows Inbox when maintenance.read is granted without messages.read", () => {
    const perms = new Set(["maintenance.read"]);
    const items = filterOwnerNavForPermissions(perms, OWNER_WORKSPACE_NAV);
    assert.equal(items.some((i) => i.href === "/messages"), true);
  });

  it("hides Inbox when neither messages nor maintenance read is granted", () => {
    const perms = new Set(["tenants.read"]);
    const items = filterOwnerNavForPermissions(perms, OWNER_WORKSPACE_NAV);
    assert.equal(items.some((i) => i.href === "/messages"), false);
  });
});
