-- Properties module: platform-admin feature flag + multi-property domain tables

ALTER TABLE "SalonOwner" ADD COLUMN "propertiesModuleEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SalonOwner" ADD COLUMN "propertiesModuleEnabledAt" TIMESTAMP(3);
ALTER TABLE "SalonOwner" ADD COLUMN "propertiesModuleDisabledAt" TIMESTAMP(3);

CREATE TYPE "ManagedPropertyType" AS ENUM ('RESIDENTIAL', 'COMMERCIAL', 'MIXED_USE');
CREATE TYPE "ManagedPropertyStatus" AS ENUM ('ACTIVE', 'ARCHIVED');
CREATE TYPE "PropertyUnitType" AS ENUM ('RESIDENTIAL', 'COMMERCIAL', 'OTHER');
CREATE TYPE "PropertyOccupancyStatus" AS ENUM ('VACANT', 'OCCUPIED', 'NOTICE');
CREATE TYPE "PropertyLeaseStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ENDED', 'ARCHIVED');
CREATE TYPE "PropertyLedgerEntryType" AS ENUM ('CHARGE', 'PAYMENT', 'ADJUSTMENT');
CREATE TYPE "PropertyNoticeStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');
CREATE TYPE "PropertyNoticeEmailStatus" AS ENUM ('QUEUED', 'PAUSED', 'SENDING', 'SENT', 'FAILED', 'DELIVERED', 'BOUNCED');
CREATE TYPE "PropertySenderVerificationStatus" AS ENUM ('UNVERIFIED', 'PENDING', 'VERIFIED');
CREATE TYPE "PropertyPortalConnectionStatus" AS ENUM ('DISCONNECTED', 'PENDING', 'CONNECTED');

CREATE TABLE "PropertyPortalConfig" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "portalDisplayName" VARCHAR(200),
    "portalUrl" VARCHAR(2048),
    "tenantSignInUrl" VARCHAR(2048),
    "noticeSenderName" VARCHAR(200),
    "noticeFromAddress" VARCHAR(320),
    "noticeFromVerification" "PropertySenderVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "noticeFromVerifiedAt" TIMESTAMP(3),
    "replyToAddress" VARCHAR(320),
    "portalConnectionStatus" "PropertyPortalConnectionStatus" NOT NULL DEFAULT 'DISCONNECTED',
    "portalConnectedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PropertyPortalConfig_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PropertyPortalConfig_ownerId_key" ON "PropertyPortalConfig"("ownerId");

CREATE TABLE "ManagedProperty" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "addressLine1" VARCHAR(200) NOT NULL,
    "addressLine2" VARCHAR(200),
    "city" VARCHAR(100) NOT NULL,
    "state" VARCHAR(40) NOT NULL,
    "postalCode" VARCHAR(20) NOT NULL,
    "country" VARCHAR(2) NOT NULL DEFAULT 'US',
    "type" "ManagedPropertyType" NOT NULL DEFAULT 'RESIDENTIAL',
    "status" "ManagedPropertyStatus" NOT NULL DEFAULT 'ACTIVE',
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ManagedProperty_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ManagedProperty_ownerId_status_idx" ON "ManagedProperty"("ownerId", "status");
CREATE INDEX "ManagedProperty_ownerId_name_idx" ON "ManagedProperty"("ownerId", "name");

CREATE TABLE "PropertyUnit" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "type" "PropertyUnitType" NOT NULL DEFAULT 'RESIDENTIAL',
    "occupancyStatus" "PropertyOccupancyStatus" NOT NULL DEFAULT 'VACANT',
    "askingRentCents" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PropertyUnit_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PropertyUnit_ownerId_propertyId_idx" ON "PropertyUnit"("ownerId", "propertyId");
CREATE INDEX "PropertyUnit_propertyId_archivedAt_idx" ON "PropertyUnit"("propertyId", "archivedAt");

CREATE TABLE "PropertyTenant" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "phone" VARCHAR(40),
    "passwordHash" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PropertyTenant_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PropertyTenant_ownerId_email_key" ON "PropertyTenant"("ownerId", "email");
CREATE INDEX "PropertyTenant_ownerId_archivedAt_idx" ON "PropertyTenant"("ownerId", "archivedAt");

CREATE TABLE "PropertyLease" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "agreedRentCents" INTEGER NOT NULL DEFAULT 0,
    "dueDay" INTEGER NOT NULL DEFAULT 1,
    "status" "PropertyLeaseStatus" NOT NULL DEFAULT 'DRAFT',
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PropertyLease_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PropertyLease_ownerId_status_idx" ON "PropertyLease"("ownerId", "status");
CREATE INDEX "PropertyLease_ownerId_unitId_idx" ON "PropertyLease"("ownerId", "unitId");
CREATE INDEX "PropertyLease_propertyId_status_idx" ON "PropertyLease"("propertyId", "status");

CREATE TABLE "PropertyLeaseTenant" (
    "id" TEXT NOT NULL,
    "leaseId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PropertyLeaseTenant_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PropertyLeaseTenant_leaseId_tenantId_key" ON "PropertyLeaseTenant"("leaseId", "tenantId");
CREATE INDEX "PropertyLeaseTenant_tenantId_idx" ON "PropertyLeaseTenant"("tenantId");

CREATE TABLE "PropertyLedgerEntry" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "leaseId" TEXT NOT NULL,
    "type" "PropertyLedgerEntryType" NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PropertyLedgerEntry_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PropertyLedgerEntry_ownerId_leaseId_occurredAt_idx" ON "PropertyLedgerEntry"("ownerId", "leaseId", "occurredAt");
CREATE INDEX "PropertyLedgerEntry_leaseId_occurredAt_idx" ON "PropertyLedgerEntry"("leaseId", "occurredAt");

CREATE TABLE "PropertyNotice" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "leaseId" TEXT NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" TEXT NOT NULL,
    "status" "PropertyNoticeStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PropertyNotice_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PropertyNotice_ownerId_status_createdAt_idx" ON "PropertyNotice"("ownerId", "status", "createdAt");
CREATE INDEX "PropertyNotice_leaseId_status_idx" ON "PropertyNotice"("leaseId", "status");

CREATE TABLE "PropertyNoticeRecipient" (
    "id" TEXT NOT NULL,
    "noticeId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PropertyNoticeRecipient_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PropertyNoticeRecipient_noticeId_tenantId_key" ON "PropertyNoticeRecipient"("noticeId", "tenantId");
CREATE INDEX "PropertyNoticeRecipient_tenantId_idx" ON "PropertyNoticeRecipient"("tenantId");

CREATE TABLE "PropertyNoticeEmail" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "noticeId" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "toEmail" VARCHAR(320) NOT NULL,
    "status" "PropertyNoticeEmailStatus" NOT NULL DEFAULT 'QUEUED',
    "idempotencyKey" VARCHAR(120) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" VARCHAR(1000),
    "pausedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "bouncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PropertyNoticeEmail_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PropertyNoticeEmail_idempotencyKey_key" ON "PropertyNoticeEmail"("idempotencyKey");
CREATE INDEX "PropertyNoticeEmail_status_createdAt_idx" ON "PropertyNoticeEmail"("status", "createdAt");
CREATE INDEX "PropertyNoticeEmail_ownerId_status_idx" ON "PropertyNoticeEmail"("ownerId", "status");
CREATE INDEX "PropertyNoticeEmail_noticeId_idx" ON "PropertyNoticeEmail"("noticeId");

CREATE TABLE "PropertyApiKey" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "keyPrefix" VARCHAR(16) NOT NULL,
    "secretHash" VARCHAR(128) NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PropertyApiKey_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PropertyApiKey_ownerId_revokedAt_idx" ON "PropertyApiKey"("ownerId", "revokedAt");
CREATE INDEX "PropertyApiKey_keyPrefix_idx" ON "PropertyApiKey"("keyPrefix");

CREATE TABLE "PropertyTenantInvite" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "tokenHash" VARCHAR(128) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PropertyTenantInvite_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PropertyTenantInvite_tokenHash_key" ON "PropertyTenantInvite"("tokenHash");
CREATE INDEX "PropertyTenantInvite_ownerId_tenantId_idx" ON "PropertyTenantInvite"("ownerId", "tenantId");
CREATE INDEX "PropertyTenantInvite_expiresAt_idx" ON "PropertyTenantInvite"("expiresAt");

CREATE TABLE "PropertyTenantSession" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "tokenHash" VARCHAR(128) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3),
    CONSTRAINT "PropertyTenantSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PropertyTenantSession_tokenHash_key" ON "PropertyTenantSession"("tokenHash");
CREATE INDEX "PropertyTenantSession_ownerId_tenantId_idx" ON "PropertyTenantSession"("ownerId", "tenantId");
CREATE INDEX "PropertyTenantSession_expiresAt_idx" ON "PropertyTenantSession"("expiresAt");

ALTER TABLE "PropertyPortalConfig" ADD CONSTRAINT "PropertyPortalConfig_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "SalonOwner"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ManagedProperty" ADD CONSTRAINT "ManagedProperty_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "SalonOwner"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PropertyUnit" ADD CONSTRAINT "PropertyUnit_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "SalonOwner"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PropertyUnit" ADD CONSTRAINT "PropertyUnit_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "ManagedProperty"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PropertyTenant" ADD CONSTRAINT "PropertyTenant_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "SalonOwner"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PropertyLease" ADD CONSTRAINT "PropertyLease_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "SalonOwner"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PropertyLease" ADD CONSTRAINT "PropertyLease_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "ManagedProperty"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PropertyLease" ADD CONSTRAINT "PropertyLease_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "PropertyUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PropertyLeaseTenant" ADD CONSTRAINT "PropertyLeaseTenant_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "PropertyLease"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PropertyLeaseTenant" ADD CONSTRAINT "PropertyLeaseTenant_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "PropertyTenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PropertyLedgerEntry" ADD CONSTRAINT "PropertyLedgerEntry_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "SalonOwner"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PropertyLedgerEntry" ADD CONSTRAINT "PropertyLedgerEntry_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "PropertyLease"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PropertyNotice" ADD CONSTRAINT "PropertyNotice_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "SalonOwner"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PropertyNotice" ADD CONSTRAINT "PropertyNotice_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "PropertyLease"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PropertyNoticeRecipient" ADD CONSTRAINT "PropertyNoticeRecipient_noticeId_fkey" FOREIGN KEY ("noticeId") REFERENCES "PropertyNotice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PropertyNoticeRecipient" ADD CONSTRAINT "PropertyNoticeRecipient_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "PropertyTenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PropertyNoticeEmail" ADD CONSTRAINT "PropertyNoticeEmail_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "SalonOwner"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PropertyNoticeEmail" ADD CONSTRAINT "PropertyNoticeEmail_noticeId_fkey" FOREIGN KEY ("noticeId") REFERENCES "PropertyNotice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PropertyNoticeEmail" ADD CONSTRAINT "PropertyNoticeEmail_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "PropertyNoticeRecipient"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PropertyApiKey" ADD CONSTRAINT "PropertyApiKey_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "SalonOwner"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PropertyTenantInvite" ADD CONSTRAINT "PropertyTenantInvite_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "SalonOwner"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PropertyTenantInvite" ADD CONSTRAINT "PropertyTenantInvite_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "PropertyTenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PropertyTenantSession" ADD CONSTRAINT "PropertyTenantSession_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "SalonOwner"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PropertyTenantSession" ADD CONSTRAINT "PropertyTenantSession_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "PropertyTenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
