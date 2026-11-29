-- CreateTable
CREATE TABLE IF NOT EXISTS "AuthSecurityEvent" (
    "id" TEXT NOT NULL,
    "kind" VARCHAR(64) NOT NULL,
    "entityType" VARCHAR(40) NOT NULL,
    "entityId" VARCHAR(80),
    "entityLabel" VARCHAR(200),
    "userId" TEXT,
    "ownerId" TEXT,
    "emailNormalized" VARCHAR(320),
    "ipMasked" VARCHAR(64),
    "uaHash" VARCHAR(64),
    "deviceLabel" VARCHAR(120),
    "summary" VARCHAR(500) NOT NULL,
    "meta" JSONB,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthSecurityEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "BehaviorSecurityAlert" (
    "id" TEXT NOT NULL,
    "fingerprint" VARCHAR(190) NOT NULL,
    "scope" VARCHAR(16) NOT NULL,
    "severity" VARCHAR(16) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'OPEN',
    "ruleId" VARCHAR(80) NOT NULL,
    "ruleTitle" VARCHAR(160) NOT NULL,
    "ruleExplanation" VARCHAR(500) NOT NULL,
    "observedSummary" VARCHAR(500) NOT NULL,
    "expectedSummary" VARCHAR(500),
    "sparseData" BOOLEAN NOT NULL DEFAULT false,
    "entityType" VARCHAR(40) NOT NULL,
    "entityId" VARCHAR(80),
    "entityLabel" VARCHAR(200),
    "userId" TEXT,
    "ownerId" TEXT,
    "triggeredAt" TIMESTAMP(3) NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,
    "eventCount" INTEGER NOT NULL DEFAULT 1,
    "supportingEvents" JSONB,
    "relatedEntityLabels" JSONB,
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgedByEmail" VARCHAR(320),
    "resolvedAt" TIMESTAMP(3),
    "resolvedByEmail" VARCHAR(320),
    "reviewNote" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BehaviorSecurityAlert_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AuthSecurityEvent_occurredAt_idx" ON "AuthSecurityEvent"("occurredAt");
CREATE INDEX IF NOT EXISTS "AuthSecurityEvent_userId_occurredAt_idx" ON "AuthSecurityEvent"("userId", "occurredAt");
CREATE INDEX IF NOT EXISTS "AuthSecurityEvent_ownerId_occurredAt_idx" ON "AuthSecurityEvent"("ownerId", "occurredAt");
CREATE INDEX IF NOT EXISTS "AuthSecurityEvent_kind_occurredAt_idx" ON "AuthSecurityEvent"("kind", "occurredAt");
CREATE INDEX IF NOT EXISTS "AuthSecurityEvent_uaHash_occurredAt_idx" ON "AuthSecurityEvent"("uaHash", "occurredAt");

CREATE UNIQUE INDEX IF NOT EXISTS "BehaviorSecurityAlert_fingerprint_key" ON "BehaviorSecurityAlert"("fingerprint");
CREATE INDEX IF NOT EXISTS "BehaviorSecurityAlert_status_severity_triggeredAt_idx" ON "BehaviorSecurityAlert"("status", "severity", "triggeredAt");
CREATE INDEX IF NOT EXISTS "BehaviorSecurityAlert_scope_status_triggeredAt_idx" ON "BehaviorSecurityAlert"("scope", "status", "triggeredAt");
CREATE INDEX IF NOT EXISTS "BehaviorSecurityAlert_userId_triggeredAt_idx" ON "BehaviorSecurityAlert"("userId", "triggeredAt");
CREATE INDEX IF NOT EXISTS "BehaviorSecurityAlert_ownerId_triggeredAt_idx" ON "BehaviorSecurityAlert"("ownerId", "triggeredAt");
CREATE INDEX IF NOT EXISTS "BehaviorSecurityAlert_entityType_triggeredAt_idx" ON "BehaviorSecurityAlert"("entityType", "triggeredAt");
CREATE INDEX IF NOT EXISTS "BehaviorSecurityAlert_ruleId_triggeredAt_idx" ON "BehaviorSecurityAlert"("ruleId", "triggeredAt");
