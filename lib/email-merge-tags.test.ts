import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyEmailMergeTags } from "@/lib/email-merge-tags";

describe("applyEmailMergeTags", () => {
  const tags = {
    salonName: "Shear Beauty",
    tenantName: "Alex",
    amount: "$100.00",
    dueDate: "1/15/2026",
    daysPastDue: "3",
    portalLink: "https://nxrent.com/portal",
  };

  it("replaces camelCase tags", () => {
    assert.equal(
      applyEmailMergeTags("Past due at {{salonName}} for {{tenantName}}", tags),
      "Past due at Shear Beauty for Alex",
    );
  });

  it("replaces lowercase salonname alias from custom templates", () => {
    assert.equal(
      applyEmailMergeTags("Payment Past Due — Action Required | {{salonname}}", tags),
      "Payment Past Due — Action Required | Shear Beauty",
    );
  });

  it("accepts snake_case and spaced variants", () => {
    assert.equal(
      applyEmailMergeTags("{{salon_name}} · {{days_past_due}} days", tags),
      "Shear Beauty · 3 days",
    );
  });

  it("leaves unknown tags unchanged", () => {
    assert.equal(applyEmailMergeTags("Hi {{unknownTag}}", tags), "Hi {{unknownTag}}");
  });
});
