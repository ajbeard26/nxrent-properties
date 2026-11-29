-- Online convenience fee (owner-configurable) for Stripe/Square checkout and autopay
ALTER TABLE "SalonOwner" ADD COLUMN "onlineConvenienceFeeEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SalonOwner" ADD COLUMN "onlineConvenienceFeePercent" DOUBLE PRECISION NOT NULL DEFAULT 3.5;
ALTER TABLE "SalonOwner" ADD COLUMN "onlineConvenienceFeeFlatCents" INTEGER NOT NULL DEFAULT 30;
