-- AddColumn: dunning email sequence fields on LateFeePolicy
ALTER TABLE "LateFeePolicy" ADD COLUMN "dunningEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "LateFeePolicy" ADD COLUMN "dunningDaysBeforeDue" INTEGER;
ALTER TABLE "LateFeePolicy" ADD COLUMN "dunningDaysAfterDue1" INTEGER DEFAULT 3;
ALTER TABLE "LateFeePolicy" ADD COLUMN "dunningDaysAfterDue2" INTEGER DEFAULT 7;
ALTER TABLE "LateFeePolicy" ADD COLUMN "dunningDaysAfterDue3" INTEGER DEFAULT 14;
