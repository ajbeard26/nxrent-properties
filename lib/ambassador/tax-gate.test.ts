import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ambassadorW9AllowsPayout } from "@/lib/ambassador/access";

describe("ambassador tax gate", () => {
  it("blocks payouts when tax docs required and W-9 not approved", () => {
    assert.equal(ambassadorW9AllowsPayout("MISSING", true), false);
    assert.equal(ambassadorW9AllowsPayout("SUBMITTED", true), false);
    assert.equal(ambassadorW9AllowsPayout("REJECTED", true), false);
    assert.equal(ambassadorW9AllowsPayout(null, true), false);
  });

  it("allows payouts when W-9 approved or tax gate disabled", () => {
    assert.equal(ambassadorW9AllowsPayout("APPROVED", true), true);
    assert.equal(ambassadorW9AllowsPayout("MISSING", false), true);
  });
});
