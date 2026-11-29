-- CreateEnum
CREATE TYPE "AgreementTerminology" AS ENUM ('LEASE', 'LICENSE');

-- AlterTable
ALTER TABLE "SalonOwner" ADD COLUMN "agreementTerminology" "AgreementTerminology" NOT NULL DEFAULT 'LEASE';
ALTER TABLE "SalonOwner" ADD COLUMN "agreementGoverningLawNote" VARCHAR(500);
