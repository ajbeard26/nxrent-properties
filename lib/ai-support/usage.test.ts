import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { estimateCostCents } from "@/lib/ai-support/cost";

describe("estimateCostCents", () => {
  it("returns non-negative cents", () => {
    assert.equal(estimateCostCents(0, 0), 0);
    assert.ok(estimateCostCents(1_000_000, 0) >= 1);
    assert.ok(estimateCostCents(0, 1_000_000) >= 1);
  });
});
