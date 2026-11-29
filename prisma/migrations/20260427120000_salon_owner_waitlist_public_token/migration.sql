-- Public waitlist link token (nullable; unique among non-null values).
ALTER TABLE "SalonOwner" ADD COLUMN "waitlistPublicToken" VARCHAR(48);

CREATE UNIQUE INDEX "SalonOwner_waitlistPublicToken_key" ON "SalonOwner"("waitlistPublicToken");
