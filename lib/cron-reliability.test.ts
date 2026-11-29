import assert from "node:assert/strict";
import test from "node:test";
import { coiUpcomingWindow } from "./coi-reminder-window";
import { earliestDueDunningStage } from "./dunning-stage";
import { estimateNextCronRun } from "./cron-schedule";
import { safeCronError, summarizeCronResult } from "./cron-result";
import { expectedLateFeeChargeCount } from "./late-fee-timing";
import { stripeIdempotencyKey } from "./stripe-idempotency";
import { calendarDaysAfterDueInZone, isSmsQuietHours, zonedCalendarDaysBetween } from "./zoned-time";

test("quiet hours follow the salon time zone", () => {
  const zone = "America/New_York";
  assert.equal(isSmsQuietHours(new Date("2026-01-15T03:30:00.000Z"), zone), true);
  assert.equal(isSmsQuietHours(new Date("2026-01-15T12:30:00.000Z"), zone), true);
  assert.equal(isSmsQuietHours(new Date("2026-01-15T13:00:00.000Z"), zone), false);
  assert.equal(isSmsQuietHours(new Date("2026-07-15T01:30:00.000Z"), zone), true);
  assert.equal(isSmsQuietHours(new Date("2026-07-15T12:00:00.000Z"), zone), false);
});

test("calendar days stay stable across daylight saving", () => {
  const days = zonedCalendarDaysBetween(
    new Date("2026-03-07T17:00:00.000Z"),
    new Date("2026-03-09T16:00:00.000Z"),
    "America/New_York",
  );
  assert.equal(days, 2);
});

test("overdue day count uses the salon calendar", () => {
  const due = new Date("2026-01-15T03:00:00.000Z");
  const now = new Date("2026-01-15T15:00:00.000Z");
  assert.equal(calendarDaysAfterDueInZone(due, now, "America/New_York"), 1);
  assert.equal(calendarDaysAfterDueInZone(due, now, "UTC"), 0);
});

test("dunning sends the earliest missed stage once", () => {
  const stage = earliestDueDunningStage({
    status: "OVERDUE",
    daysUntilDue: -5,
    daysPastDue: 5,
    beforeDue: 3,
    afterDue: [1, 3, 7],
    completed: [],
  });
  assert.equal(stage, "stage1");
  assert.equal(
    earliestDueDunningStage({
      status: "OVERDUE",
      daysUntilDue: -5,
      daysPastDue: 5,
      beforeDue: 3,
      afterDue: [1, 3, 7],
      completed: ["stage1"],
    }),
    "stage2",
  );
  assert.equal(
    earliestDueDunningStage({
      status: "PENDING",
      daysUntilDue: 2,
      daysPastDue: -2,
      beforeDue: 3,
      afterDue: [1, null, null],
      completed: [],
    }),
    "pre_due",
  );
});

test("COI windows cover the days after an exact match is missed", () => {
  assert.equal(coiUpcomingWindow(30), 30);
  assert.equal(coiUpcomingWindow(20), 30);
  assert.equal(coiUpcomingWindow(14), 14);
  assert.equal(coiUpcomingWindow(8), 14);
  assert.equal(coiUpcomingWindow(3), 7);
  assert.equal(coiUpcomingWindow(31), null);
  assert.equal(coiUpcomingWindow(-1), null);
});

test("stripe autopay keys stay stable for the same payment", () => {
  const key = stripeIdempotencyKey("autopay", "pay_123");
  assert.equal(key, stripeIdempotencyKey("autopay", "pay_123"));
  assert.notEqual(key, stripeIdempotencyKey("autopay", "pay_456"));
  assert.ok(key.length <= 255);
});

test("next run estimate steps from the last start", () => {
  const last = new Date("2026-10-12T10:00:00.000Z");
  const now = new Date("2026-10-12T10:02:00.000Z");
  assert.equal(estimateNextCronRun("five-min", last, now)?.toISOString(), "2026-10-12T10:05:00.000Z");
  assert.equal(estimateNextCronRun("daily", null, now), null);
});

test("cron summaries drop nested customer payloads", () => {
  const summary = summarizeCronResult({
    ok: true,
    sent: 2,
    results: [{ email: "renter@example.com", token: "sk_live_secret" }],
    error: "Bearer abc renter@example.com",
  });
  assert.deepEqual(summary, { ok: true, sent: 2, results: 1, error: "Bearer [redacted] [email]" });
});

test("cron errors redact secrets", () => {
  assert.equal(safeCronError(new Error("bad sk_live_abc123")), "bad [redacted]");
});

test("one-time late fee still applies once grace has passed", () => {
  const due = new Date("2026-10-01T16:00:00.000Z");
  const now = new Date("2026-10-06T16:00:00.000Z");
  assert.equal(expectedLateFeeChargeCount(now, due, 5, "ONE_TIME", "America/New_York"), 1);
  assert.equal(expectedLateFeeChargeCount(now, due, 5, "DAILY_UNTIL_PAID", "America/New_York"), 1);
  assert.equal(expectedLateFeeChargeCount(new Date("2026-10-03T16:00:00.000Z"), due, 5, "ONE_TIME", "America/New_York"), 0);
});
