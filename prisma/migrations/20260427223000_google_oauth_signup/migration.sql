-- Google OAuth owner signup + optional password (nullable for Google-only users).

ALTER TABLE "User" ALTER COLUMN "password" DROP NOT NULL;

ALTER TABLE "User" ADD COLUMN "googleSub" VARCHAR(128);

CREATE UNIQUE INDEX "User_googleSub_key" ON "User"("googleSub");

ALTER TABLE "SalonOwner" ADD COLUMN "googleSignupStartedAt" TIMESTAMP(3);

ALTER TABLE "SalonOwner" ADD COLUMN "teamSize" VARCHAR(64);

ALTER TABLE "SalonOwner" ADD COLUMN "currentSoftware" VARCHAR(200);

ALTER TABLE "SalonOwner" ADD COLUMN "signupPhone" VARCHAR(40);

ALTER TABLE "SalonOwner" ADD COLUMN "wantsGoogleBizImport" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "SalonOwner" ADD COLUMN "onboardingNudgeEmailSentAt" TIMESTAMP(3);
