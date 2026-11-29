-- Webhook event ledger and owner plan-repair lease.

ALTER TABLE "SalonOwner" ADD COLUMN IF NOT EXISTS "planRepairLeaseUntil" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "PaymentProviderEvent" (
    "id" TEXT NOT NULL,
    "provider" VARCHAR(16) NOT NULL,
    "eventId" VARCHAR(128) NOT NULL,
    "eventType" VARCHAR(80) NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "error" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    CONSTRAINT "PaymentProviderEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PaymentProviderEvent_provider_eventId_key"
  ON "PaymentProviderEvent"("provider", "eventId");
CREATE INDEX IF NOT EXISTS "PaymentProviderEvent_receivedAt_idx"
  ON "PaymentProviderEvent"("receivedAt");
