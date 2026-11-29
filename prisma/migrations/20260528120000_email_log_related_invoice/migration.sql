-- Deduplicate dunning sends per invoice + automation type
ALTER TABLE "EmailLog" ADD COLUMN IF NOT EXISTS "relatedInvoiceId" TEXT;

CREATE INDEX IF NOT EXISTS "EmailLog_ownerId_type_relatedInvoiceId_idx"
  ON "EmailLog"("ownerId", "type", "relatedInvoiceId");
