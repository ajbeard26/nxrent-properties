-- CreateEnum
CREATE TYPE "OwnerPaymentMode" AS ENUM ('OWNER_DIRECT', 'PLATFORM_COLLECT');

-- AlterTable
ALTER TABLE "SalonOwner"
ADD COLUMN "paymentMode" "OwnerPaymentMode" NOT NULL DEFAULT 'OWNER_DIRECT';
