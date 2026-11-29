import assert from "node:assert/strict";
import test from "node:test";
import { buildOwnerWorkspaceClosureFeedback } from "./owner-workspace-closure-feedback";

test("closed workspace feedback asks the owner why they left", () => {
  const feedback = buildOwnerWorkspaceClosureFeedback({
    workspaceName: "Exquisite Health & Beauty",
    supportEmail: "support@nxrent.com",
    inactive: false,
  });

  assert.equal(feedback.prompt, "Would you tell us why you closed?");
  assert.equal(feedback.subject, "Workspace closure feedback - Exquisite Health & Beauty");
  assert.match(feedback.body, /What was difficult or missing\?/);
  assert.match(feedback.href, /^mailto:support@nxrent\.com\?/);
  assert.match(feedback.href, /Workspace%20closure%20feedback%20-%20Exquisite%20Health%20%26%20Beauty/);
});

test("inactive closure feedback uses neutral wording", () => {
  const feedback = buildOwnerWorkspaceClosureFeedback({
    workspaceName: "Exquisite Health & Beauty",
    supportEmail: "support@nxrent.com",
    inactive: true,
  });

  assert.equal(feedback.prompt, "Was this closure expected?");
});
