-- CreateTable
CREATE TABLE "UserTrustedDevice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" VARCHAR(128) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "userAgent" VARCHAR(512),

    CONSTRAINT "UserTrustedDevice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UserTrustedDevice_userId_idx" ON "UserTrustedDevice"("userId");

-- CreateIndex
CREATE INDEX "UserTrustedDevice_expiresAt_idx" ON "UserTrustedDevice"("expiresAt");

-- AddForeignKey
ALTER TABLE "UserTrustedDevice" ADD CONSTRAINT "UserTrustedDevice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
