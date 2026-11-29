-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "leaseSignedName" VARCHAR(200);
