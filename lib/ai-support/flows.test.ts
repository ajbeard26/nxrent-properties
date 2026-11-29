import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseGuidedTopic, getGuidedStep, GUIDED_QUICK_ACTIONS, wantsEscalate } from "@/lib/ai-support/flows";
import { parseAiConversationTranscript } from "@/lib/ai-support/transcript";

describe("ai support guided flows", () => {
  it("parses quick labels", () => {
    assert.equal(parseGuidedTopic("I'm a New Salon Owner"), "new_owner");
    assert.equal(parseGuidedTopic("Payments & Payouts"), "payments_payouts");
    assert.equal(parseGuidedTopic("Talk to Support"), "talk_to_support");
  });

  it("has steps for every quick action", () => {
    for (const action of GUIDED_QUICK_ACTIONS) {
      const step = getGuidedStep(action.id);
      assert.ok(step.prompt.length > 10);
    }
  });

  it("does not treat a normal payments question as talk to support", () => {
    assert.equal(parseGuidedTopic("Payments & Payouts"), "payments_payouts");
    assert.equal(parseGuidedTopic("I need help with suite setup"), null);
  });
});

describe("wantsEscalate", () => {
  it("treats Talk to Support as an escalate request", () => {
    assert.equal(wantsEscalate("Talk to Support"), true);
    assert.equal(wantsEscalate("escalate"), true);
    assert.equal(wantsEscalate("Payments & Payouts"), false);
  });
});

describe("parseAiConversationTranscript", () => {
  it("splits a dumped AI handoff into chat turns", () => {
    const parsed = parseAiConversationTranscript(
      [
        "Please help with my NXRENT question.",
        "",
        "--- AI conversation transcript ---",
        "[ASSISTANT] Welcome to NXRENT.",
        "",
        "[USER] Payments & Payouts",
      ].join("\n"),
    );
    assert.ok(parsed);
    assert.equal(parsed?.intro, "Please help with my NXRENT question.");
    assert.equal(parsed?.turns.length, 2);
    assert.equal(parsed?.turns[0]?.role, "ASSISTANT");
    assert.equal(parsed?.turns[1]?.body, "Payments & Payouts");
  });
});
