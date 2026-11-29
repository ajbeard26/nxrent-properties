import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AUTO_BILLING_HOLD_NOTE,
  AUTO_BILLING_HOLD_NOTE_LEGACY,
  OVERDUE_SUBSCRIPTION_HOLD_NOTE_LEGACY,
} from "@/lib/owner-billing-standing-constants";
import {
  ownerStandingNoteForDisplay,
  resolveOwnerAccessGateKind,
} from "@/lib/owner-workspace-hold-copy";

describe("owner workspace hold copy", () => {
  it("keeps payment hold and billing suspend on separate screens", () => {
    assert.equal(resolveOwnerAccessGateKind("PAYMENT_REQUIRED", AUTO_BILLING_HOLD_NOTE), "payment-hold");
    assert.equal(
      resolveOwnerAccessGateKind(
        "SUSPENDED",
        "Workspace automatically suspended after 5 days on billing hold with no payment received.",
      ),
      "billing-suspend",
    );
    assert.equal(resolveOwnerAccessGateKind("SUSPENDED", "Policy review"), "staff-suspend");
  });

  it("rewrites stored hold notes into owner language", () => {
    assert.match(ownerStandingNoteForDisplay(AUTO_BILLING_HOLD_NOTE) || "", /NXRENT plan/);
    assert.match(ownerStandingNoteForDisplay(AUTO_BILLING_HOLD_NOTE_LEGACY) || "", /trial ended/i);
    assert.match(ownerStandingNoteForDisplay(OVERDUE_SUBSCRIPTION_HOLD_NOTE_LEGACY) || "", /due date/);
  });
});
