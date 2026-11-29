ALTER TABLE "Tenant"
ADD COLUMN "businessName" VARCHAR(160),
ADD COLUMN "birthDate" DATE,
ADD COLUMN "websiteUrl" VARCHAR(255),
ADD COLUMN "instagramUrl" VARCHAR(255),
ADD COLUMN "facebookUrl" VARCHAR(255),
ADD COLUMN "tiktokUrl" VARCHAR(255),
ADD COLUMN "emergencyContactAddress" VARCHAR(255);

ALTER TABLE "TenantDocument"
ADD COLUMN "externalUrl" VARCHAR(2048);
