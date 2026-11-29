-- AlterTable
ALTER TABLE "SupportTicket" ADD COLUMN IF NOT EXISTS "assignedAdminUserId" TEXT;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SupportTicket_assignedAdminUserId_status_updatedAt_idx"
  ON "SupportTicket"("assignedAdminUserId", "status", "updatedAt");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'SupportTicket_assignedAdminUserId_fkey'
  ) THEN
    ALTER TABLE "SupportTicket"
      ADD CONSTRAINT "SupportTicket_assignedAdminUserId_fkey"
      FOREIGN KEY ("assignedAdminUserId") REFERENCES "User"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
