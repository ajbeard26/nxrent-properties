-- Additive schema changes only. Existing closure requests are NOT converted
-- into permanent deletion consent by this migration.
-- AlterTable
ALTER TABLE "SalonOwner" ADD COLUMN     "returningCustomer" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "ownerId" TEXT;

-- CreateTable
CREATE TABLE "CustomerEligibility" (
    "id" TEXT NOT NULL,
    "emailHash" TEXT NOT NULL,
    "authUserId" TEXT,
    "providerCustomerId" TEXT,
    "introRedeemedAt" TIMESTAMP(3),
    "requiresReview" BOOLEAN NOT NULL DEFAULT false,
    "exceptionUntil" TIMESTAMP(3),
    "returnedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerEligibility_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FormerCustomer" (
    "id" TEXT NOT NULL,
    "previousWorkspaceId" TEXT NOT NULL,
    "eligibilityId" TEXT,
    "authUserId" TEXT,
    "name" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "originalSignupAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL,
    "previousPlan" TEXT NOT NULL,
    "returnedAt" TIMESTAMP(3),
    "retainedUntil" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FormerCustomer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkspaceClosureJob" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "authUserId" TEXT,
    "revokedMemberUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "formerCustomerId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'cancel_pending',
    "reason" VARCHAR(200) NOT NULL,
    "feedback" VARCHAR(2000),
    "feedbackExpiresAt" TIMESTAMP(3) NOT NULL,
    "legalHold" BOOLEAN NOT NULL DEFAULT false,
    "legalHoldReason" VARCHAR(500),
    "manifest" JSONB NOT NULL DEFAULT '[]',
    "cancellationConfirmedAt" TIMESTAMP(3),
    "credentialsRevokedAt" TIMESTAMP(3),
    "financialArchivedAt" TIMESTAMP(3),
    "filesDeletedAt" TIMESTAMP(3),
    "contentDeletedAt" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "ownerNotifiedAt" TIMESTAMP(3),
    "adminNotifiedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseToken" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkspaceClosureJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetainedWorkspaceRecord" (
    "id" TEXT NOT NULL,
    "previousWorkspaceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "referenceId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "retainedUntil" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RetainedWorkspaceRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CustomerEligibility_emailHash_key" ON "CustomerEligibility"("emailHash");

-- CreateIndex
CREATE INDEX "CustomerEligibility_authUserId_idx" ON "CustomerEligibility"("authUserId");

-- CreateIndex
CREATE INDEX "CustomerEligibility_expiresAt_idx" ON "CustomerEligibility"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "FormerCustomer_previousWorkspaceId_key" ON "FormerCustomer"("previousWorkspaceId");

-- CreateIndex
CREATE INDEX "FormerCustomer_authUserId_closedAt_idx" ON "FormerCustomer"("authUserId", "closedAt");

-- CreateIndex
CREATE INDEX "FormerCustomer_retainedUntil_idx" ON "FormerCustomer"("retainedUntil");

-- CreateIndex
CREATE UNIQUE INDEX "WorkspaceClosureJob_ownerId_key" ON "WorkspaceClosureJob"("ownerId");

-- CreateIndex
CREATE INDEX "WorkspaceClosureJob_status_nextAttemptAt_leaseUntil_idx" ON "WorkspaceClosureJob"("status", "nextAttemptAt", "leaseUntil");

-- CreateIndex
CREATE INDEX "RetainedWorkspaceRecord_retainedUntil_idx" ON "RetainedWorkspaceRecord"("retainedUntil");

-- CreateIndex
CREATE UNIQUE INDEX "RetainedWorkspaceRecord_previousWorkspaceId_kind_referenceI_key" ON "RetainedWorkspaceRecord"("previousWorkspaceId", "kind", "referenceId");

-- CreateIndex
CREATE INDEX "Notification_ownerId_idx" ON "Notification"("ownerId");

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "SalonOwner"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Classify legacy notifications only where the identity has one unambiguous
-- workspace. Shared identities remain unclassified for reviewed migration.
UPDATE "Notification" n SET "ownerId" = o.id
FROM "SalonOwner" o
WHERE n."ownerId" IS NULL AND n."userId" = o."userId"
  AND NOT EXISTS (SELECT 1 FROM "OwnerTeamMember" m WHERE m."userId" = n."userId" AND m."ownerId" <> o.id)
  AND NOT EXISTS (SELECT 1 FROM "Tenant" t JOIN "Location" l ON l.id = t."locationId" WHERE t."userId" = n."userId" AND l."ownerId" <> o.id);
UPDATE "Notification" n SET "ownerId" = l."ownerId"
FROM "Tenant" t JOIN "Location" l ON l.id = t."locationId"
WHERE n."ownerId" IS NULL AND n."userId" = t."userId"
  AND NOT EXISTS (SELECT 1 FROM "OwnerTeamMember" m WHERE m."userId" = n."userId" AND m."ownerId" <> l."ownerId")
  AND NOT EXISTS (SELECT 1 FROM "SalonOwner" o WHERE o."userId" = n."userId" AND o.id <> l."ownerId");
ALTER TABLE "WorkspaceClosureJob" ADD CONSTRAINT "WorkspaceClosureJob_status_check"
  CHECK ("status" IN ('cancel_pending', 'queued', 'deleting', 'held', 'failed', 'completed'));

-- Classify legacy notifications only where the identity has one unambiguous
-- workspace. Shared identities remain unclassified for reviewed migration.
UPDATE "Notification" n SET "ownerId" = o.id
FROM "SalonOwner" o
WHERE n."ownerId" IS NULL AND n."userId" = o."userId"
  AND NOT EXISTS (SELECT 1 FROM "OwnerTeamMember" m WHERE m."userId" = n."userId" AND m."ownerId" <> o.id)
  AND NOT EXISTS (SELECT 1 FROM "Tenant" t JOIN "Location" l ON l.id = t."locationId" WHERE t."userId" = n."userId" AND l."ownerId" <> o.id);
UPDATE "Notification" n SET "ownerId" = l."ownerId"
FROM "Tenant" t JOIN "Location" l ON l.id = t."locationId"
WHERE n."ownerId" IS NULL AND n."userId" = t."userId"
  AND NOT EXISTS (SELECT 1 FROM "OwnerTeamMember" m WHERE m."userId" = n."userId" AND m."ownerId" <> l."ownerId")
  AND NOT EXISTS (SELECT 1 FROM "SalonOwner" o WHERE o."userId" = n."userId" AND o.id <> l."ownerId");
ALTER TABLE "WorkspaceClosureJob" ADD CONSTRAINT "WorkspaceClosureJob_status_check"
  CHECK ("status" IN ('cancel_pending', 'queued', 'deleting', 'held', 'failed', 'completed'));
