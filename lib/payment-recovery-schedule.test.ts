import assert from "node:assert/strict";
import test from "node:test";
import { recoveryNextAtAfterStage } from "./payment-recovery-schedule";

const base = new Date("2026-09-17T12:00:00.000Z");

test("failed payments receive a prompt first recovery touch", () => {
  assert.equal(
    recoveryNextAtAfterStage(0, base, "FAILED")?.toISOString(),
    "2026-09-17T12:15:00.000Z",
  );
});

test("failed payment follow-ups use one-day then two-day spacing", () => {
  assert.equal(
    recoveryNextAtAfterStage(1, base, "FAILED")?.toISOString(),
    "2026-09-18T12:00:00.000Z",
  );
  assert.equal(
    recoveryNextAtAfterStage(2, base, "FAILED")?.toISOString(),
    "2026-09-19T12:00:00.000Z",
  );
  assert.equal(recoveryNextAtAfterStage(3, base, "FAILED"), null);
});

test("abandoned checkout recovery begins after a short cooling period", () => {
  assert.equal(
    recoveryNextAtAfterStage(0, base, "ABANDONED")?.toISOString(),
    "2026-09-17T12:30:00.000Z",
  );
});
