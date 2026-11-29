-- Shared owner + renter onboarding checklist (manual steps stored as JSON array of ids).
ALTER TABLE "Tenant" ADD COLUMN "onboardingChecklistDone" JSONB NOT NULL DEFAULT '[]';
