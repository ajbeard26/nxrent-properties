-- Cron execution ledger, autopay overlap lease.

ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "autopayLeaseUntil" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "CronJobControl" (
    "slug" TEXT NOT NULL,
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "leaseToken" VARCHAR(64),
    "leaseUntil" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CronJobControl_pkey" PRIMARY KEY ("slug")
);

CREATE TABLE IF NOT EXISTS "CronRun" (
    "id" TEXT NOT NULL,
    "slug" VARCHAR(64) NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "trigger" VARCHAR(16) NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "durationMs" INTEGER,
    "error" TEXT,
    "summary" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CronRun_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "CronRun_slug_startedAt_idx" ON "CronRun"("slug", "startedAt");
CREATE INDEX IF NOT EXISTS "CronRun_status_startedAt_idx" ON "CronRun"("status", "startedAt");
