-- AlterTable
ALTER TABLE "User" ADD COLUMN "fraudMarkedAt" TIMESTAMP(3),
ADD COLUMN "fraudMarkedReason" VARCHAR(500),
ADD COLUMN "fraudMarkedByEmail" VARCHAR(320);

-- CreateTable
CREATE TABLE "BannedIp" (
    "id" TEXT NOT NULL,
    "ip" VARCHAR(64) NOT NULL,
    "reason" VARCHAR(500),
    "note" VARCHAR(500),
    "sourceOwnerId" VARCHAR(80),
    "sourceUserId" VARCHAR(80),
    "sourceEmail" VARCHAR(320),
    "createdByUserId" VARCHAR(80),
    "createdByEmail" VARCHAR(320) NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BannedIp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BannedIp_ip_key" ON "BannedIp"("ip");
CREATE INDEX "BannedIp_createdAt_idx" ON "BannedIp"("createdAt");
CREATE INDEX "BannedIp_expiresAt_idx" ON "BannedIp"("expiresAt");
