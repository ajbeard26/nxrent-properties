ALTER TABLE "SalonOwner"
ADD COLUMN "vacancyAutoSendEnabled" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "WaitlistEntry"
ADD COLUMN "applicationChecklist" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN "applicationDecisionNotes" TEXT,
ADD COLUMN "convertedTenantId" TEXT;

CREATE UNIQUE INDEX "WaitlistEntry_convertedTenantId_key"
ON "WaitlistEntry"("convertedTenantId");

ALTER TABLE "SecurityDepositCloseout"
ADD COLUMN "evidence" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN "checklist" JSONB NOT NULL DEFAULT '{}';
