-- CreateTable
CREATE TABLE IF NOT EXISTS "SecuritySignInAlert" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" VARCHAR(128) NOT NULL,
    "purpose" VARCHAR(40) NOT NULL DEFAULT 'login_alert_recovery',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "accountEmail" VARCHAR(320) NOT NULL,
    "signedInAt" TIMESTAMP(3) NOT NULL,
    "timeZone" VARCHAR(64),
    "deviceLabel" VARCHAR(80),
    "osLabel" VARCHAR(80),
    "locationLabel" VARCHAR(120),
    "ipMasked" VARCHAR(64),
    "uaHash" VARCHAR(64),
    "kind" VARCHAR(40) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SecuritySignInAlert_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "SecuritySignInAlert_tokenHash_key" ON "SecuritySignInAlert"("tokenHash");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SecuritySignInAlert_userId_createdAt_idx" ON "SecuritySignInAlert"("userId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SecuritySignInAlert_userId_uaHash_createdAt_idx" ON "SecuritySignInAlert"("userId", "uaHash", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SecuritySignInAlert_expiresAt_idx" ON "SecuritySignInAlert"("expiresAt");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'SecuritySignInAlert_userId_fkey'
  ) THEN
    ALTER TABLE "SecuritySignInAlert"
      ADD CONSTRAINT "SecuritySignInAlert_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
