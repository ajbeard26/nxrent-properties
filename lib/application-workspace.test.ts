import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applicationStageLabel,
  buildLifecycleSteps,
  buildMoveInChecklist,
  nextWorkspaceAction,
} from "@/app/waitlist/_components/application-workspace-ui";
import type { WaitlistEntry } from "@/app/waitlist/_components/types";

function entry(overrides: Partial<WaitlistEntry> = {}): WaitlistEntry {
  return {
    id: "w1",
    name: "Antonio B",
    email: "a@example.com",
    phone: "555-0100",
    notes: null,
    suitePreference: "Room available",
    desiredStart: "2026-07-24T00:00:00.000Z",
    leadSource: "MANUAL",
    leadSourceDetail: null,
    leadSourceUrl: null,
    utmSource: null,
    utmMedium: null,
    utmCampaign: null,
    status: "WAITING",
    pipelineStage: "APPLICATION_SUBMITTED",
    pipelineStageChangedAt: "2026-01-01T00:00:00.000Z",
    applicationStage: "NEW",
    applicationSubmittedAt: "2026-01-02T00:00:00.000Z",
    applicationReviewedAt: null,
    applicationDecidedAt: null,
    applicationBusinessName: null,
    applicationSpecialty: null,
    applicationExperienceYears: null,
    applicationLicenseNumber: null,
    applicationLicenseState: null,
    applicationLocationId: null,
    applicationSuiteId: null,
    applicationMonthlyBudget: null,
    applicationChecklist: null,
    applicationDecisionNotes: null,
    applicationAnswers: null,
    applicationPublicToken: null,
    applicationPublicExpiresAt: null,
    applicationInfoRequestedAt: null,
    applicationInfoRequestedFields: null,
    convertedTenantId: null,
    convertedAt: null,
    followUpAt: null,
    followUpReminderSentAt: null,
    tourAt: null,
    tourLocation: null,
    tourInviteSentAt: null,
    tourReminderSentAt: null,
    tourStatus: null,
    tourCompletedAt: null,
    tourNoShowAt: null,
    tourRecoverySentAt: null,
    matchedSuiteId: null,
    matchScore: null,
    matchReasons: null,
    vacancyInviteSentAt: null,
    followUpSequenceStep: 0,
    followUpSequenceStartedAt: null,
    followUpSequenceNextAt: null,
    followUpSequencePausedAt: null,
    tourBookingToken: null,
    tourBookingExpiresAt: null,
    tourBookedByProspectAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("application workspace helpers", () => {
  it("labels application stages without exposing internal enums", () => {
    assert.equal(applicationStageLabel("NEW"), "New");
    assert.equal(applicationStageLabel("DECLINED"), "Denied");
    assert.equal(applicationStageLabel(null), "New");
  });

  it("recommends approve for a new application and move-in after approval", () => {
    assert.equal(nextWorkspaceAction(entry()).kind, "approve");
    assert.equal(nextWorkspaceAction(entry({ applicationStage: "APPROVED" })).kind, "movein");
    assert.equal(
      nextWorkspaceAction(entry({ convertedTenantId: "t1", status: "CONVERTED", applicationStage: "CONVERTED" })).kind,
      "renter",
    );
    assert.equal(nextWorkspaceAction(entry({ applicationStage: "DECLINED" })).kind, "none");
  });

  it("does not mark move-in steps complete without saved records", () => {
    const items = buildMoveInChecklist(entry({ desiredStart: null }));
    assert.equal(items.find((item) => item.id === "approved")?.done, false);
    assert.equal(items.find((item) => item.id === "workspace")?.done, false);
    assert.equal(items.find((item) => item.id === "rent")?.done, false);
    assert.equal(items.find((item) => item.id === "activated")?.done, false);
    assert.equal(items.find((item) => item.id === "move-in-date")?.done, false);

    const approved = buildMoveInChecklist(
      entry({
        applicationStage: "APPROVED",
        applicationLocationId: "loc1",
        applicationMonthlyBudget: 1200,
        pipelineStage: "AGREEMENT_SIGNED",
      }),
    );
    assert.equal(approved.find((item) => item.id === "approved")?.done, true);
    assert.equal(approved.find((item) => item.id === "workspace")?.done, true);
    assert.equal(approved.find((item) => item.id === "agreement-signed")?.done, true);
    assert.equal(approved.find((item) => item.id === "move-in-date")?.done, true);
    assert.equal(approved.find((item) => item.id === "activated")?.done, false);
  });

  it("treats denied as a closed outcome, not a happy-path step", () => {
    const steps = buildLifecycleSteps(entry({ applicationStage: "DECLINED" }));
    assert.equal(steps.at(-1)?.label, "Denied");
    assert.equal(steps.some((step) => step.id === "active"), false);
  });
});
