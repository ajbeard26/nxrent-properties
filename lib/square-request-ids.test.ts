import assert from "node:assert/strict";
import test from "node:test";
import {
  createSquareIdempotencyKey,
  createSquareReferenceId,
} from "./square-request-ids";

test("Square idempotency keys stay within the API limit", () => {
  const key = createSquareIdempotencyKey(
    "card-on-file",
    "tenant_".repeat(20),
    "source_".repeat(20),
  );

  assert.ok(key.length <= 45);
  assert.match(key, /^[a-z0-9-]+$/);
});

test("Square idempotency keys are stable for retries and unique by request", () => {
  const first = createSquareIdempotencyKey("card-on-file", "tenant-1", "source-1");
  const retry = createSquareIdempotencyKey("card-on-file", "tenant-1", "source-1");
  const nextRequest = createSquareIdempotencyKey("card-on-file", "tenant-1", "source-2");

  assert.equal(first, retry);
  assert.notEqual(first, nextRequest);
});

test("Square reference IDs preserve short IDs and bound long IDs", () => {
  assert.equal(createSquareReferenceId("payment-123"), "payment-123");
  assert.ok(createSquareReferenceId("payment-".repeat(20)).length <= 40);
});
