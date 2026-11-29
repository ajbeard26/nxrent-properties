-- CreateEnum
CREATE TYPE "AmbassadorStatus" AS ENUM ('APPLIED', 'UNDER_REVIEW', 'APPROVED', 'ACTIVE', 'SUSPENDED', 'REJECTED', 'CLOSED');
CREATE TYPE "AmbassadorTier" AS ENUM ('STARTER', 'RISING', 'ELITE', 'LEGEND');
CREATE TYPE "AmbassadorPayoutMethodType" AS ENUM ('ACH', 'CHECK');
CREATE TYPE "AmbassadorAchAccountType" AS ENUM ('CHECKING', 'SAVINGS');
CREATE TYPE "AmbassadorAchVerificationStatus" AS ENUM ('UNVERIFIED', 'PENDING', 'VERIFIED', 'FAILED');
CREATE TYPE "AmbassadorCommissionEntryKind" AS ENUM ('EARNED', 'AVAILABLE', 'PAID', 'REVERSED', 'ADJUSTMENT');
CREATE TYPE "AmbassadorCommissionEntryStatus" AS ENUM ('PENDING', 'AVAILABLE', 'PAID', 'REVERSED');
CREATE TYPE "AmbassadorPayoutStatus" AS ENUM ('PENDING_ELIGIBILITY', 'ELIGIBLE', 'AWAITING_APPROVAL', 'APPROVED', 'PROCESSING', 'ACH_INITIATED', 'CHECK_ISSUED', 'CHECK_MAILED', 'PAID', 'FAILED', 'RETURNED', 'VOIDED', 'CANCELLED');
CREATE TYPE "AmbassadorTaxRegistrationType" AS ENUM ('INDIVIDUAL', 'BUSINESS');
CREATE TYPE "AmbassadorTaxDocStatus" AS ENUM ('MISSING', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'EXPIRED');
CREATE TYPE "AmbassadorTaxDocumentKind" AS ENUM ('W9', 'FORM_1099', 'ANNUAL_EARNINGS', 'OTHER');
CREATE TYPE "AmbassadorReferralStatus" AS ENUM ('CLICKED', 'SIGNED_UP', 'ACTIVE_PAYING', 'CHURNED', 'DISQUALIFIED');

-- CreateTable
CREATE TABLE "AmbassadorProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "AmbassadorStatus" NOT NULL DEFAULT 'APPLIED',
    "tier" "AmbassadorTier" NOT NULL DEFAULT 'STARTER',
    "referralCode" VARCHAR(32) NOT NULL,
    "displayName" VARCHAR(120),
    "phone" VARCHAR(32),
    "preferredPayoutMethod" "AmbassadorPayoutMethodType",
    "payoutSecurityHoldUntil" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "activatedAt" TIMESTAMP(3),
    "suspendedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AmbassadorProfile_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AmbassadorApplication" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "fullName" VARCHAR(160) NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "phone" VARCHAR(32),
    "city" VARCHAR(80),
    "state" VARCHAR(40),
    "socialHandles" TEXT,
    "experience" TEXT,
    "whyJoin" TEXT,
    "audienceSize" VARCHAR(80),
    "status" "AmbassadorStatus" NOT NULL DEFAULT 'APPLIED',
    "reviewNote" VARCHAR(1000),
    "reviewedByEmail" VARCHAR(320),
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AmbassadorApplication_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AmbassadorReferral" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "referralCode" VARCHAR(32) NOT NULL,
    "referredOwnerId" TEXT,
    "referredEmail" VARCHAR(320),
    "status" "AmbassadorReferralStatus" NOT NULL DEFAULT 'CLICKED',
    "signedUpAt" TIMESTAMP(3),
    "firstPaidAt" TIMESTAMP(3),
    "churnedAt" TIMESTAMP(3),
    "paidMonthsCounted" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AmbassadorReferral_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AmbassadorCommissionLedger" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "referralId" TEXT,
    "kind" "AmbassadorCommissionEntryKind" NOT NULL,
    "status" "AmbassadorCommissionEntryStatus" NOT NULL DEFAULT 'PENDING',
    "amountCents" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'usd',
    "commissionRateBps" INTEGER NOT NULL DEFAULT 2000,
    "sourceInvoiceId" VARCHAR(64),
    "sourcePeriodStart" TIMESTAMP(3),
    "sourcePeriodEnd" TIMESTAMP(3),
    "availableAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "payoutId" TEXT,
    "note" VARCHAR(500),
    "fingerprint" VARCHAR(120) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AmbassadorCommissionLedger_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AmbassadorPayoutMethodAch" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "accountKind" VARCHAR(20) NOT NULL DEFAULT 'INDIVIDUAL',
    "legalHolderName" VARCHAR(160) NOT NULL,
    "bankName" VARCHAR(120) NOT NULL,
    "accountType" "AmbassadorAchAccountType" NOT NULL DEFAULT 'CHECKING',
    "routingNumberEnc" TEXT NOT NULL,
    "accountNumberEnc" TEXT NOT NULL,
    "accountLast4" VARCHAR(4) NOT NULL,
    "routingLast4" VARCHAR(4) NOT NULL,
    "authorizationAcceptedAt" TIMESTAMP(3) NOT NULL,
    "verificationStatus" "AmbassadorAchVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AmbassadorPayoutMethodAch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AmbassadorPayoutMethodCheck" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "legalPayeeName" VARCHAR(160) NOT NULL,
    "businessName" VARCHAR(160),
    "addressLine1" VARCHAR(160) NOT NULL,
    "addressLine2" VARCHAR(160),
    "city" VARCHAR(80) NOT NULL,
    "state" VARCHAR(40) NOT NULL,
    "postalCode" VARCHAR(20) NOT NULL,
    "country" VARCHAR(2) NOT NULL DEFAULT 'US',
    "addressConfirmedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AmbassadorPayoutMethodCheck_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AmbassadorPayoutBatch" (
    "id" TEXT NOT NULL,
    "label" VARCHAR(120),
    "methodFilter" "AmbassadorPayoutMethodType",
    "createdByEmail" VARCHAR(320) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AmbassadorPayoutBatch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AmbassadorPayout" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "batchId" TEXT,
    "method" "AmbassadorPayoutMethodType" NOT NULL,
    "status" "AmbassadorPayoutStatus" NOT NULL DEFAULT 'PENDING_ELIGIBILITY',
    "grossCents" INTEGER NOT NULL,
    "feeCents" INTEGER NOT NULL DEFAULT 0,
    "netCents" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'usd',
    "idempotencyKey" VARCHAR(120) NOT NULL,
    "estimatedProcessAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "approvedByEmail" VARCHAR(320),
    "paidAt" TIMESTAMP(3),
    "failedReason" VARCHAR(500),
    "reconcileNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AmbassadorPayout_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AmbassadorPayoutEvent" (
    "id" TEXT NOT NULL,
    "payoutId" TEXT NOT NULL,
    "fromStatus" "AmbassadorPayoutStatus",
    "toStatus" "AmbassadorPayoutStatus" NOT NULL,
    "actorEmail" VARCHAR(320),
    "note" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AmbassadorPayoutEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AmbassadorAchTransfer" (
    "id" TEXT NOT NULL,
    "payoutId" TEXT NOT NULL,
    "transactionRef" VARCHAR(120),
    "initiatedAt" TIMESTAMP(3),
    "confirmedAt" TIMESTAMP(3),
    "documentationPath" VARCHAR(500),
    "recordedByEmail" VARCHAR(320),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AmbassadorAchTransfer_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AmbassadorCheckPayment" (
    "id" TEXT NOT NULL,
    "payoutId" TEXT NOT NULL,
    "checkNumber" VARCHAR(40),
    "payeeSnapshot" VARCHAR(200) NOT NULL,
    "addressSnapshot" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3),
    "mailedAt" TIMESTAMP(3),
    "trackingNumber" VARCHAR(80),
    "clearedAt" TIMESTAMP(3),
    "stoppedAt" TIMESTAMP(3),
    "voidedAt" TIMESTAMP(3),
    "replacedByCheckId" TEXT,
    "recordedByEmail" VARCHAR(320),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AmbassadorCheckPayment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AmbassadorTaxProfile" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "registrationType" "AmbassadorTaxRegistrationType" NOT NULL DEFAULT 'INDIVIDUAL',
    "legalName" VARCHAR(160),
    "businessName" VARCHAR(160),
    "taxIdEnc" TEXT,
    "taxIdLast4" VARCHAR(4),
    "w9Status" "AmbassadorTaxDocStatus" NOT NULL DEFAULT 'MISSING',
    "reviewedByEmail" VARCHAR(320),
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AmbassadorTaxProfile_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AmbassadorTaxDocument" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "kind" "AmbassadorTaxDocumentKind" NOT NULL,
    "storagePath" VARCHAR(500) NOT NULL,
    "fileName" VARCHAR(200) NOT NULL,
    "mimeType" VARCHAR(100) NOT NULL,
    "status" "AmbassadorTaxDocStatus" NOT NULL DEFAULT 'SUBMITTED',
    "taxYear" INTEGER,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "reviewedByEmail" VARCHAR(320),
    CONSTRAINT "AmbassadorTaxDocument_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AmbassadorResource" (
    "id" TEXT NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "description" TEXT,
    "category" VARCHAR(40) NOT NULL DEFAULT 'GENERAL',
    "url" VARCHAR(500) NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "published" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AmbassadorResource_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AmbassadorSupportTicket" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "subject" VARCHAR(200) NOT NULL,
    "body" TEXT NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AmbassadorSupportTicket_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AmbassadorAuditLog" (
    "id" TEXT NOT NULL,
    "profileId" TEXT,
    "actorEmail" VARCHAR(320),
    "action" VARCHAR(80) NOT NULL,
    "meta" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AmbassadorAuditLog_pkey" PRIMARY KEY ("id")
);

-- Indexes & uniques
CREATE UNIQUE INDEX "AmbassadorProfile_userId_key" ON "AmbassadorProfile"("userId");
CREATE UNIQUE INDEX "AmbassadorProfile_referralCode_key" ON "AmbassadorProfile"("referralCode");
CREATE INDEX "AmbassadorProfile_status_createdAt_idx" ON "AmbassadorProfile"("status", "createdAt");
CREATE INDEX "AmbassadorProfile_tier_idx" ON "AmbassadorProfile"("tier");

CREATE UNIQUE INDEX "AmbassadorApplication_profileId_key" ON "AmbassadorApplication"("profileId");
CREATE INDEX "AmbassadorApplication_status_createdAt_idx" ON "AmbassadorApplication"("status", "createdAt");
CREATE INDEX "AmbassadorApplication_email_idx" ON "AmbassadorApplication"("email");

CREATE UNIQUE INDEX "AmbassadorReferral_referredOwnerId_key" ON "AmbassadorReferral"("referredOwnerId");
CREATE INDEX "AmbassadorReferral_profileId_status_idx" ON "AmbassadorReferral"("profileId", "status");
CREATE INDEX "AmbassadorReferral_referralCode_createdAt_idx" ON "AmbassadorReferral"("referralCode", "createdAt");

CREATE UNIQUE INDEX "AmbassadorCommissionLedger_fingerprint_key" ON "AmbassadorCommissionLedger"("fingerprint");
CREATE INDEX "AmbassadorCommissionLedger_profileId_status_availableAt_idx" ON "AmbassadorCommissionLedger"("profileId", "status", "availableAt");
CREATE INDEX "AmbassadorCommissionLedger_payoutId_idx" ON "AmbassadorCommissionLedger"("payoutId");
CREATE INDEX "AmbassadorCommissionLedger_referralId_createdAt_idx" ON "AmbassadorCommissionLedger"("referralId", "createdAt");

CREATE UNIQUE INDEX "AmbassadorPayoutMethodAch_profileId_key" ON "AmbassadorPayoutMethodAch"("profileId");
CREATE UNIQUE INDEX "AmbassadorPayoutMethodCheck_profileId_key" ON "AmbassadorPayoutMethodCheck"("profileId");

CREATE UNIQUE INDEX "AmbassadorPayout_idempotencyKey_key" ON "AmbassadorPayout"("idempotencyKey");
CREATE INDEX "AmbassadorPayout_profileId_status_createdAt_idx" ON "AmbassadorPayout"("profileId", "status", "createdAt");
CREATE INDEX "AmbassadorPayout_status_createdAt_idx" ON "AmbassadorPayout"("status", "createdAt");
CREATE INDEX "AmbassadorPayout_batchId_idx" ON "AmbassadorPayout"("batchId");
CREATE INDEX "AmbassadorPayout_method_status_idx" ON "AmbassadorPayout"("method", "status");

CREATE INDEX "AmbassadorPayoutEvent_payoutId_createdAt_idx" ON "AmbassadorPayoutEvent"("payoutId", "createdAt");
CREATE UNIQUE INDEX "AmbassadorAchTransfer_payoutId_key" ON "AmbassadorAchTransfer"("payoutId");
CREATE UNIQUE INDEX "AmbassadorCheckPayment_payoutId_key" ON "AmbassadorCheckPayment"("payoutId");
CREATE UNIQUE INDEX "AmbassadorCheckPayment_checkNumber_key" ON "AmbassadorCheckPayment"("checkNumber");
CREATE INDEX "AmbassadorCheckPayment_issuedAt_idx" ON "AmbassadorCheckPayment"("issuedAt");

CREATE UNIQUE INDEX "AmbassadorTaxProfile_profileId_key" ON "AmbassadorTaxProfile"("profileId");
CREATE INDEX "AmbassadorTaxDocument_profileId_kind_taxYear_idx" ON "AmbassadorTaxDocument"("profileId", "kind", "taxYear");
CREATE INDEX "AmbassadorResource_published_sortOrder_idx" ON "AmbassadorResource"("published", "sortOrder");
CREATE INDEX "AmbassadorSupportTicket_profileId_status_createdAt_idx" ON "AmbassadorSupportTicket"("profileId", "status", "createdAt");
CREATE INDEX "AmbassadorAuditLog_profileId_createdAt_idx" ON "AmbassadorAuditLog"("profileId", "createdAt");
CREATE INDEX "AmbassadorAuditLog_action_createdAt_idx" ON "AmbassadorAuditLog"("action", "createdAt");

-- ForeignKeys
ALTER TABLE "AmbassadorProfile" ADD CONSTRAINT "AmbassadorProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AmbassadorApplication" ADD CONSTRAINT "AmbassadorApplication_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "AmbassadorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AmbassadorReferral" ADD CONSTRAINT "AmbassadorReferral_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "AmbassadorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AmbassadorReferral" ADD CONSTRAINT "AmbassadorReferral_referredOwnerId_fkey" FOREIGN KEY ("referredOwnerId") REFERENCES "SalonOwner"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AmbassadorCommissionLedger" ADD CONSTRAINT "AmbassadorCommissionLedger_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "AmbassadorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AmbassadorCommissionLedger" ADD CONSTRAINT "AmbassadorCommissionLedger_referralId_fkey" FOREIGN KEY ("referralId") REFERENCES "AmbassadorReferral"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AmbassadorCommissionLedger" ADD CONSTRAINT "AmbassadorCommissionLedger_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "AmbassadorPayout"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AmbassadorPayoutMethodAch" ADD CONSTRAINT "AmbassadorPayoutMethodAch_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "AmbassadorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AmbassadorPayoutMethodCheck" ADD CONSTRAINT "AmbassadorPayoutMethodCheck_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "AmbassadorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AmbassadorPayout" ADD CONSTRAINT "AmbassadorPayout_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "AmbassadorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AmbassadorPayout" ADD CONSTRAINT "AmbassadorPayout_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "AmbassadorPayoutBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AmbassadorPayoutEvent" ADD CONSTRAINT "AmbassadorPayoutEvent_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "AmbassadorPayout"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AmbassadorAchTransfer" ADD CONSTRAINT "AmbassadorAchTransfer_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "AmbassadorPayout"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AmbassadorCheckPayment" ADD CONSTRAINT "AmbassadorCheckPayment_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "AmbassadorPayout"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AmbassadorTaxProfile" ADD CONSTRAINT "AmbassadorTaxProfile_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "AmbassadorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AmbassadorTaxDocument" ADD CONSTRAINT "AmbassadorTaxDocument_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "AmbassadorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AmbassadorSupportTicket" ADD CONSTRAINT "AmbassadorSupportTicket_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "AmbassadorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AmbassadorAuditLog" ADD CONSTRAINT "AmbassadorAuditLog_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "AmbassadorProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
