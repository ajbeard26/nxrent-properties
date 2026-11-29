import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parseWaitlistHubTab,
  waitlistHubTabHref,
} from "@/app/waitlist/_components/waitlist-sections";
import {
  boardColumnForStage,
  isSensitiveBoardDrop,
} from "@/lib/waitlist-pipeline";

describe("waitlist hub tabs", () => {
  it("defaults to overview and keeps legacy links working", () => {
    assert.equal(parseWaitlistHubTab(null), "overview");
    assert.equal(parseWaitlistHubTab("pipeline"), "pipeline");
    assert.equal(parseWaitlistHubTab("applications"), "applications");
    assert.equal(parseWaitlistHubTab("apply"), "applications");
    assert.equal(parseWaitlistHubTab("matches"), "matches");
    assert.equal(parseWaitlistHubTab("public"), "public");
    assert.equal(waitlistHubTabHref("overview"), "/waitlist");
    assert.equal(waitlistHubTabHref("tours"), "/waitlist?tab=tours");
  });
});

describe("pipeline board columns", () => {
  it("groups backend stages into owner-facing columns", () => {
    assert.equal(boardColumnForStage("NEW_LEAD"), "NEW_LEADS");
    assert.equal(boardColumnForStage("CONTACTED"), "NEW_LEADS");
    assert.equal(boardColumnForStage("APPLICATION_SUBMITTED"), "APPLICATION");
    assert.equal(boardColumnForStage("UNDER_REVIEW"), "REVIEW");
    assert.equal(boardColumnForStage("TOUR_SCHEDULED"), "TOUR");
    assert.equal(boardColumnForStage("AGREEMENT_SENT"), "ONBOARDING");
    assert.equal(boardColumnForStage("ACTIVE_RENTER"), "CONVERTED");
    assert.equal(boardColumnForStage("DENIED"), "DENIED");
  });

  it("requires confirmation for sensitive drops", () => {
    assert.equal(isSensitiveBoardDrop("APPROVED"), true);
    assert.equal(isSensitiveBoardDrop("DENIED"), true);
    assert.equal(isSensitiveBoardDrop("NEW_LEAD"), false);
  });
});
