ALTER TABLE "Tenant"
ADD COLUMN "driversLicenseState" VARCHAR(2),
ADD COLUMN "driversLicenseExpiresAt" DATE,
ADD COLUMN "emergencyContactName" VARCHAR(120);
