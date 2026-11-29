ALTER TABLE "SalonOwner"
  ADD COLUMN "ownerSmsPhone" VARCHAR(40),
  ADD COLUMN "ownerSmsAlertsEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "ownerSmsPaymentReceivedEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "ownerSmsBillingEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "ownerSmsConsentAt" TIMESTAMP(3);

ALTER TABLE "SmsLog"
  ADD COLUMN "body" TEXT,
  ADD COLUMN "providerMessageId" VARCHAR(128),
  ADD COLUMN "providerStatus" VARCHAR(64),
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX "SmsLog_providerMessageId_idx" ON "SmsLog"("providerMessageId");
