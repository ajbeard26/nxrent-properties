import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mapMessageForApi, normalizeMessageChannel } from "@/lib/message-channel";

describe("message channel tagging", () => {
  it("defaults unknown channels to IN_APP", () => {
    assert.equal(normalizeMessageChannel(undefined), "IN_APP");
    assert.equal(normalizeMessageChannel("sms"), "SMS");
    assert.equal(normalizeMessageChannel("SYSTEM"), "SYSTEM");
  });

  it("maps SMS delivery fields from smsLog", () => {
    const mapped = mapMessageForApi({
      id: "m1",
      senderRole: "OWNER",
      body: "Hello",
      createdAt: new Date("2026-01-02T00:00:00.000Z"),
      channel: "SMS",
      smsLogId: "log1",
      workOrderId: null,
      smsLog: { status: "delivered", providerStatus: "delivered", error: null },
    });
    assert.equal(mapped.channel, "SMS");
    assert.equal(mapped.smsStatus, "delivered");
    assert.equal(mapped.smsProviderStatus, "delivered");
  });

  it("hides sms status for in-app messages", () => {
    const mapped = mapMessageForApi({
      id: "m2",
      senderRole: "TENANT",
      body: "Hi",
      createdAt: "2026-01-02T00:00:00.000Z",
      channel: "IN_APP",
      smsLog: { status: "sent", providerStatus: "sent", error: null },
    });
    assert.equal(mapped.smsStatus, null);
  });
});
