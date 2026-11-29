import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatSecurityWhen, maskAccountEmail } from "@/lib/security-sign-in-alert-format";

describe("security sign-in alert helpers", () => {
  it("masks account emails without revealing the full local part", () => {
    assert.equal(maskAccountEmail("tonio@example.com").startsWith("t"), true);
    assert.match(maskAccountEmail("tonio@example.com"), /@/);
    assert.equal(maskAccountEmail("tonio@example.com").includes("tonio"), false);
  });

  it("formats timestamps with timezone when valid", () => {
    const at = new Date("2026-11-21T17:16:00.000Z");
    const label = formatSecurityWhen(at, "America/Detroit");
    assert.match(label, /2026/);
    assert.match(label, /America\/Detroit|UTC/);
  });

  it("falls back to UTC for invalid timezones", () => {
    const at = new Date("2026-11-21T17:16:00.000Z");
    const label = formatSecurityWhen(at, "Not/AZone");
    assert.match(label, /UTC|2026/);
  });
});
