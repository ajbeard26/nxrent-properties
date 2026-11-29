-- CreateEnum
CREATE TYPE "AdminStaffTier" AS ENUM ('SUPPORT', 'BILLING', 'SUPER_ADMIN');

-- AlterTable
ALTER TABLE "User" ADD COLUMN "adminStaffTier" "AdminStaffTier" NOT NULL DEFAULT 'SUPER_ADMIN';
