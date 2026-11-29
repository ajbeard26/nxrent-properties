-- AlterTable: add tourAt to WaitlistEntry for dedicated tour scheduling (separate from owner notes)
ALTER TABLE "WaitlistEntry" ADD COLUMN "tourAt" TIMESTAMP(3);
