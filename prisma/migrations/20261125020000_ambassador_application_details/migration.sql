-- AlterTable
ALTER TABLE "AmbassadorApplication" ADD COLUMN IF NOT EXISTS "companyName" VARCHAR(160);
ALTER TABLE "AmbassadorApplication" ADD COLUMN IF NOT EXISTS "website" VARCHAR(320);
ALTER TABLE "AmbassadorApplication" ADD COLUMN IF NOT EXISTS "primaryChannel" VARCHAR(80);
ALTER TABLE "AmbassadorApplication" ADD COLUMN IF NOT EXISTS "hearAbout" VARCHAR(160);
ALTER TABLE "AmbassadorApplication" ADD COLUMN IF NOT EXISTS "preferredPayoutInterest" VARCHAR(20);
ALTER TABLE "AmbassadorApplication" ADD COLUMN IF NOT EXISTS "termsAcceptedAt" TIMESTAMP(3);
ALTER TABLE "AmbassadorApplication" ADD COLUMN IF NOT EXISTS "privacyAcceptedAt" TIMESTAMP(3);
ALTER TABLE "AmbassadorApplication" ADD COLUMN IF NOT EXISTS "termsVersion" VARCHAR(40);
