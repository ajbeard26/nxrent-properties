-- AlterTable
ALTER TABLE "SupportTicketReply" ADD COLUMN IF NOT EXISTS "isInternal" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SupportTicketReply_ticketId_isInternal_createdAt_idx"
  ON "SupportTicketReply"("ticketId", "isInternal", "createdAt");
