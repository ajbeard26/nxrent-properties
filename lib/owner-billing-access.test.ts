import test from "node:test";
import assert from "node:assert/strict";
import { ownerBillingRecoveryApiAllowed } from "./owner-billing-access";

test("recovery always permits billing reads and payment actions", () => {
  for (const path of ["/api/billing", "/api/billing/lifecycle", "/api/billing/checkout", "/api/billing/customer-portal", "/api/auth/logout", "/api/support-tickets"]) {
    for (const method of ["GET", "POST"]) assert.equal(ownerBillingRecoveryApiAllowed(path, method), true);
  }
});
test("held/suspended/canceled recovery cannot bypass restrictions through direct API reads or writes", () => {
  for (const path of ["/api/tenants", "/api/invoices", "/api/locations", "/api/reports", "/api/settings/providers", "/api/billing-exports", "/api/billingevil"]) {
    for (const method of ["GET", "HEAD", "POST", "PATCH", "DELETE"]) assert.equal(ownerBillingRecoveryApiAllowed(path, method), false, `${method} ${path}`);
  }
});
test("account settings remain readable but cannot change workspace configuration", () => {
  assert.equal(ownerBillingRecoveryApiAllowed("/api/settings/", "GET"), true);
  assert.equal(ownerBillingRecoveryApiAllowed("/api/settings", "POST"), false);
  assert.equal(ownerBillingRecoveryApiAllowed("/api/owner/me", "GET"), true);
});
