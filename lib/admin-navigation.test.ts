import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { adminNavLeafActive, flattenAdminNavLeaves } from "./admin-nav";
import { adminBreadcrumbCurrentPage, deriveAdminPageHeader } from "./admin-header";

describe("admin navigation destinations", () => {
  it("highlights only Former Customers on its nested route", () => {
    const active = flattenAdminNavLeaves().filter((leaf) => adminNavLeafActive("/admin/clients/former-customers", leaf));
    assert.deepEqual(active.map((leaf) => leaf.href), ["/admin/clients/former-customers"]);
  });
  it("keeps Owners selected for an owner detail page", () => {
    assert.equal(adminNavLeafActive("/admin/clients/owner/owner-123", { href: "/admin/clients" }), true);
    assert.equal(adminNavLeafActive("/admin/clients/former-customers/record-123", { href: "/admin/clients" }), false);
  });
  it("respects exact destinations, query strings and path boundaries", () => {
    assert.equal(adminNavLeafActive("/admin/clients/former-customers/?filter=all", { href: "/admin/clients/former-customers" }), true);
    assert.equal(adminNavLeafActive("/admin/clients-extra", { href: "/admin/clients" }), false);
    assert.equal(adminNavLeafActive("/admin/tools/billing", { href: "/admin/tools", exact: true }), false);
  });
  it("uses the correct nested page title and breadcrumb", () => {
    assert.equal(deriveAdminPageHeader("/admin/clients/former-customers").title, "Former Customers");
    assert.equal(adminBreadcrumbCurrentPage("/admin/clients/former-customers"), "Former Customers");
    assert.equal(deriveAdminPageHeader("/admin/clients/owner/123").title, "Owners");
    assert.equal(deriveAdminPageHeader("/admin/workspaces/closures").title, "Closures & Feedback");
  });
});
