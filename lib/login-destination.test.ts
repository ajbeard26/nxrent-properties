import assert from "node:assert/strict";
import test from "node:test";
import { resolveLoginDestination } from "./login-destination";

test("keeps renters inside the renter portal", () => {
  assert.equal(
    resolveLoginDestination({ requestedPath: "/dashboard", roleRedirect: "/portal", role: "TENANT" }),
    "/portal",
  );
  assert.equal(
    resolveLoginDestination({ requestedPath: "/portal/pay", roleRedirect: "/portal", role: "TENANT" }),
    "/portal/pay",
  );
});

test("keeps owners and admins in their own account surfaces", () => {
  assert.equal(
    resolveLoginDestination({ requestedPath: "/portal/pay", roleRedirect: "/dashboard", role: "OWNER" }),
    "/dashboard",
  );
  assert.equal(
    resolveLoginDestination({ requestedPath: "/admin/support", roleRedirect: "/admin", role: "ADMIN" }),
    "/admin/support",
  );
});

test("rejects external and cross-role return paths", () => {
  assert.equal(
    resolveLoginDestination({ requestedPath: "https://example.com", roleRedirect: "/portal", role: "TENANT" }),
    "/portal",
  );
  assert.equal(
    resolveLoginDestination({ requestedPath: "/dashboard", roleRedirect: "/admin", role: "ADMIN" }),
    "/admin",
  );
});
