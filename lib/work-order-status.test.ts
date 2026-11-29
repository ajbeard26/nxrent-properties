import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { WORK_ORDER_DISPLAY_STATUS, workOrderDisplayStatus } from "@/lib/work-order-status";

describe("work order display status map", () => {
  it("maps stored enums to product labels without expanding the enum", () => {
    assert.equal(WORK_ORDER_DISPLAY_STATUS.OPEN, "New");
    assert.equal(WORK_ORDER_DISPLAY_STATUS.IN_PROGRESS, "In Progress");
    assert.equal(WORK_ORDER_DISPLAY_STATUS.WAITING_ON_TENANT, "Waiting on Renter");
    assert.equal(WORK_ORDER_DISPLAY_STATUS.COMPLETED, "Completed");
  });

  it("falls back safely for unknown values", () => {
    assert.equal(workOrderDisplayStatus("OPEN"), "New");
    assert.equal(workOrderDisplayStatus("OTHER"), "OTHER");
  });
});
