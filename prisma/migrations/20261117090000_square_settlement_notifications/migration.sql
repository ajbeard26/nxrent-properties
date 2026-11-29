-- Additive only. Existing payments do not opt into receipt delivery/backfill.
ALTER TABLE "Payment"
  ADD COLUMN "settlementNotifyPending" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "settlementNotifyNextAt" TIMESTAMP(3),
  ADD COLUMN "settlementNotifyLeaseUntil" TIMESTAMP(3),
  ADD COLUMN "settlementNotifiedAt" TIMESTAMP(3),
  ADD COLUMN "settlementNotifyError" TEXT,
  ADD COLUMN "settlementNotifyAttempts" INTEGER NOT NULL DEFAULT 0;
CREATE INDEX "Payment_settlementNotifyPending_settlementNotifyNextAt_idx" ON "Payment"("settlementNotifyPending", "settlementNotifyNextAt");
