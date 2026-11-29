-- AlterTable
ALTER TABLE "EmailLog" ADD COLUMN "ownerId" TEXT;

-- CreateIndex
CREATE INDEX "EmailLog_ownerId_createdAt_idx" ON "EmailLog"("ownerId", "createdAt");

-- AddForeignKey
ALTER TABLE "EmailLog" ADD CONSTRAINT "EmailLog_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "SalonOwner"("id") ON DELETE SET NULL ON UPDATE CASCADE;
