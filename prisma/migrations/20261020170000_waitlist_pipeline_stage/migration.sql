ALTER TABLE "WaitlistEntry"
ADD COLUMN "pipelineStage" VARCHAR(40) NOT NULL DEFAULT 'NEW_LEAD',
ADD COLUMN "pipelineStageChangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "WaitlistEntry"
SET "pipelineStage" = CASE
  WHEN "status" = 'CONVERTED' OR "convertedTenantId" IS NOT NULL THEN 'ACTIVE_RENTER'
  WHEN "applicationStage" = 'APPROVED' THEN 'APPROVED'
  WHEN "applicationStage" = 'REVIEWING' THEN 'UNDER_REVIEW'
  WHEN "applicationSubmittedAt" IS NOT NULL THEN 'APPLICATION_SUBMITTED'
  WHEN "tourStatus" = 'COMPLETED' OR "tourCompletedAt" IS NOT NULL THEN 'TOUR_COMPLETED'
  WHEN "tourAt" IS NOT NULL THEN 'TOUR_SCHEDULED'
  WHEN "status" = 'CONTACTED' THEN 'CONTACTED'
  WHEN "applicationStage" = 'WAITLISTED' THEN 'WAITLISTED'
  ELSE 'NEW_LEAD'
END;

CREATE INDEX "WaitlistEntry_ownerId_pipelineStage_pipelineStageChangedAt_idx"
ON "WaitlistEntry"("ownerId", "pipelineStage", "pipelineStageChangedAt");
