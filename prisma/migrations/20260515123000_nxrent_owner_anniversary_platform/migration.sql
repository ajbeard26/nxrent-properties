-- AlterTable: track last NXRENT platform anniversary email (cron dedupe).
ALTER TABLE "SalonOwner" ADD COLUMN "nxrentPlatformAnniversaryLastKey" VARCHAR(12);

-- AlterTable: owner-anniversary copy is now platform-wide (SystemConfig); drop per-owner column.
ALTER TABLE "SalonOwner" DROP COLUMN "milestoneOwnerAnniversaryMessage";
