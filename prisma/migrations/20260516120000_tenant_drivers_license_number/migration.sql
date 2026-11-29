-- Optional renter driver's license / state ID on file (owner roster "Additional information").
ALTER TABLE "Tenant" ADD COLUMN "driversLicenseNumber" VARCHAR(64);
