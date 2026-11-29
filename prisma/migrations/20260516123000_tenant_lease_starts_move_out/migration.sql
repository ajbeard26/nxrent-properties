-- Separate occupancy vs contract term dates on renter profile / contract details.
ALTER TABLE "Tenant" ADD COLUMN "leaseStartsAt" DATE;
ALTER TABLE "Tenant" ADD COLUMN "moveOutDate" DATE;
