-- Public suite photos
CREATE TABLE "SuitePublicPhoto" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "suiteId" TEXT NOT NULL,
    "fileName" VARCHAR(255) NOT NULL,
    "mimeType" VARCHAR(80) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SuitePublicPhoto_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SuitePublicPhoto_ownerId_createdAt_idx" ON "SuitePublicPhoto"("ownerId", "createdAt");
CREATE INDEX "SuitePublicPhoto_suiteId_sortOrder_idx" ON "SuitePublicPhoto"("suiteId", "sortOrder");

ALTER TABLE "SuitePublicPhoto"
ADD CONSTRAINT "SuitePublicPhoto_ownerId_fkey"
FOREIGN KEY ("ownerId") REFERENCES "SalonOwner"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SuitePublicPhoto"
ADD CONSTRAINT "SuitePublicPhoto_suiteId_fkey"
FOREIGN KEY ("suiteId") REFERENCES "Suite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Prospect email settings
ALTER TABLE "SalonOwner" ADD COLUMN "prospectOwnerAlertsEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "SalonOwner" ADD COLUMN "prospectAutoReplyEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "SalonOwner" ADD COLUMN "prospectAutoReplySubject" VARCHAR(200);
ALTER TABLE "SalonOwner" ADD COLUMN "prospectAutoReplyBody" TEXT;
ALTER TABLE "SalonOwner" ADD COLUMN "welcomePacketEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SalonOwner" ADD COLUMN "welcomePacketWifi" VARCHAR(500);
ALTER TABLE "SalonOwner" ADD COLUMN "welcomePacketParking" VARCHAR(1000);
ALTER TABLE "SalonOwner" ADD COLUMN "welcomePacketRules" TEXT;
ALTER TABLE "SalonOwner" ADD COLUMN "welcomePacketContacts" TEXT;

-- Prospect follow-up reminders
ALTER TABLE "WaitlistEntry" ADD COLUMN "followUpAt" TIMESTAMP(3);
ALTER TABLE "WaitlistEntry" ADD COLUMN "followUpReminderSentAt" TIMESTAMP(3);

CREATE INDEX "WaitlistEntry_ownerId_followUpAt_followUpReminderSentAt_idx"
ON "WaitlistEntry"("ownerId", "followUpAt", "followUpReminderSentAt");

-- Digital welcome packets
ALTER TABLE "Tenant" ADD COLUMN "moveInDate" TIMESTAMP(3);
ALTER TABLE "Tenant" ADD COLUMN "welcomePacketSentAt" TIMESTAMP(3);
