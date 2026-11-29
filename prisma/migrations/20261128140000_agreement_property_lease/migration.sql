-- Link Documents & Agreements envelopes to Properties leases.
ALTER TABLE "AgreementDocument" ADD COLUMN IF NOT EXISTS "propertyLeaseId" TEXT;

CREATE INDEX IF NOT EXISTS "AgreementDocument_ownerId_propertyLeaseId_idx"
  ON "AgreementDocument"("ownerId", "propertyLeaseId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'AgreementDocument_propertyLeaseId_fkey'
  ) THEN
    ALTER TABLE "AgreementDocument"
      ADD CONSTRAINT "AgreementDocument_propertyLeaseId_fkey"
      FOREIGN KEY ("propertyLeaseId") REFERENCES "PropertyLease"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
