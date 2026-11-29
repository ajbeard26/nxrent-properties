-- Owner enables renter portal move-out checklist per tenant.
ALTER TABLE "Tenant" ADD COLUMN "moveOutChecklistEnabledAt" TIMESTAMP(3);
