-- AlterTable: add workspaceStandingSetAt to SalonOwner for auto-escalation tracking
ALTER TABLE "SalonOwner" ADD COLUMN "workspaceStandingSetAt" TIMESTAMP(3);
