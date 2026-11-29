-- AlterTable
ALTER TABLE "SalonOwner" ADD COLUMN "squareRefreshToken" TEXT;
ALTER TABLE "SalonOwner" ADD COLUMN "squareTokenExpiresAt" TIMESTAMP(3);
