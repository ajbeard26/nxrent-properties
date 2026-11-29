-- CreateEnum
CREATE TYPE "LeaseRenewalIntent" AS ENUM ('NONE', 'RENEW', 'DECLINE');

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN "onboardingFlowTextResponses" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "Tenant" ADD COLUMN "leaseRenewalIntent" "LeaseRenewalIntent" NOT NULL DEFAULT 'NONE';
ALTER TABLE "Tenant" ADD COLUMN "leaseRenewalRespondedAt" TIMESTAMP(3);
ALTER TABLE "Tenant" ADD COLUMN "leaseRenewalPromptedAt" TIMESTAMP(3);
