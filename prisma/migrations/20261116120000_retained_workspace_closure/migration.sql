-- CreateTable
CREATE TABLE "WorkspaceClosureRecord" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "activeOwnerId" TEXT,
    "requestedBy" TEXT,
    "workspaceName" TEXT NOT NULL,
    "ownerName" TEXT,
    "ownerEmail" TEXT,
    "previousPlan" TEXT NOT NULL,
    "previousSubscriptionId" TEXT,
    "subscriptionStatus" TEXT,
    "reason" TEXT NOT NULL,
    "otherReason" TEXT,
    "feedback" TEXT,
    "status" TEXT NOT NULL DEFAULT 'closure_pending',
    "outstandingBalances" JSONB,
    "billingVerifiedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "reactivatedAt" TIMESTAMP(3),
    "reactivationSubscriptionId" TEXT,
    "retentionReviewAt" TIMESTAMP(3) NOT NULL,
    "feedbackExpiresAt" TIMESTAMP(3) NOT NULL,
    "profileExpiresAt" TIMESTAMP(3) NOT NULL,
    "legalHold" BOOLEAN NOT NULL DEFAULT false,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "adminNotifiedAt" TIMESTAMP(3),
    "ownerNotifiedAt" TIMESTAMP(3),
    "mailAttempts" INTEGER NOT NULL DEFAULT 0,
    "mailError" TEXT,
    "nextMailAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseToken" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkspaceClosureRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WorkspaceClosureRecord_activeOwnerId_key" ON "WorkspaceClosureRecord"("activeOwnerId");

-- CreateIndex
CREATE INDEX "WorkspaceClosureRecord_status_nextAttemptAt_idx" ON "WorkspaceClosureRecord"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "WorkspaceClosureRecord_ownerId_createdAt_idx" ON "WorkspaceClosureRecord"("ownerId", "createdAt");

-- CreateIndex
CREATE INDEX "WorkspaceClosureRecord_reason_createdAt_idx" ON "WorkspaceClosureRecord"("reason", "createdAt");

-- CreateIndex
CREATE INDEX "WorkspaceClosureRecord_closedAt_idx" ON "WorkspaceClosureRecord"("closedAt");

-- These constraints apply only to new closure history; no existing workspace is changed.
ALTER TABLE "WorkspaceClosureRecord" ADD CONSTRAINT "WorkspaceClosureRecord_status_check" CHECK ("status" IN ('closure_pending', 'closed', 'reactivated', 'deletion_pending', 'deleted'));
ALTER TABLE "WorkspaceClosureRecord" ADD CONSTRAINT "WorkspaceClosureRecord_active_owner_check" CHECK ("activeOwnerId" IS NULL OR "activeOwnerId" = "ownerId");
ALTER TABLE "WorkspaceClosureRecord" ADD CONSTRAINT "WorkspaceClosureRecord_feedback_length_check" CHECK (char_length("feedback") <= 2000 AND char_length("otherReason") <= 500);
ALTER TABLE "WorkspaceClosureRecord" ADD CONSTRAINT "WorkspaceClosureRecord_closed_proof_check" CHECK ("status" NOT IN ('closed', 'reactivated') OR ("billingVerifiedAt" IS NOT NULL AND "closedAt" IS NOT NULL));
