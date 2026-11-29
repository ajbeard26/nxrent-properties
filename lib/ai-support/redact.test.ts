import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { redactSensitiveText } from "@/lib/ai-support/redact";

describe("redactSensitiveText", () => {
  it("redacts stripe secret keys", () => {
    const out = redactSensitiveText("key sk_live_abcdefghijklmnopqrstuv");
    assert.match(out, /REDACTED_STRIPE_KEY/);
    assert.equal(out.includes("sk_live_abcdefghijklmnopqrstuv"), false);
  });

  it("redacts bearer tokens", () => {
    const out = redactSensitiveText("Authorization Bearer abcdefghijklmnopqrstuvwxyz012345");
    assert.match(out, /Bearer \[REDACTED\]/);
  });
});
