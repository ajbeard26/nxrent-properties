-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN "homeAddressLine" VARCHAR(255),
ADD COLUMN "homeCity" VARCHAR(120),
ADD COLUMN "homeState" VARCHAR(64),
ADD COLUMN "homeZipCode" VARCHAR(20),
ADD COLUMN "homeAddressVerifiedAt" TIMESTAMP(3);
