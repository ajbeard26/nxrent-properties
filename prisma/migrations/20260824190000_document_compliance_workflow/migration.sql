CREATE TYPE "DocumentUploadRequestStatus" AS ENUM ('OPEN', 'COMPLETED', 'CANCELED');

ALTER TABLE "Tenant"
ADD COLUMN "specialty" VARCHAR(64);

ALTER TABLE "TenantDocument"
ADD COLUMN "ocrStatus" VARCHAR(24),
ADD COLUMN "ocrText" TEXT,
ADD COLUMN "ocrExtracted" JSONB,
ADD COLUMN "ocrScannedAt" TIMESTAMP(3),
ADD COLUMN "uploadRequestId" TEXT;

CREATE TABLE "ComplianceSpecialtyRule" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "specialty" VARCHAR(64) NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "requireLicense" BOOLEAN NOT NULL DEFAULT true,
    "requireInsurance" BOOLEAN NOT NULL DEFAULT true,
    "requireCe" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ComplianceSpecialtyRule_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DocumentUploadRequest" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "docCategory" VARCHAR(32) NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "note" VARCHAR(1000),
    "dueAt" DATE,
    "status" "DocumentUploadRequestStatus" NOT NULL DEFAULT 'OPEN',
    "sentAt" TIMESTAMP(3),
    "fulfilledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DocumentUploadRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TenantDocument_uploadRequestId_key" ON "TenantDocument"("uploadRequestId");
CREATE UNIQUE INDEX "ComplianceSpecialtyRule_ownerId_specialty_key" ON "ComplianceSpecialtyRule"("ownerId", "specialty");
CREATE INDEX "ComplianceSpecialtyRule_ownerId_active_idx" ON "ComplianceSpecialtyRule"("ownerId", "active");
CREATE INDEX "DocumentUploadRequest_ownerId_status_dueAt_idx" ON "DocumentUploadRequest"("ownerId", "status", "dueAt");
CREATE INDEX "DocumentUploadRequest_tenantId_status_createdAt_idx" ON "DocumentUploadRequest"("tenantId", "status", "createdAt");

ALTER TABLE "ComplianceSpecialtyRule"
ADD CONSTRAINT "ComplianceSpecialtyRule_ownerId_fkey"
FOREIGN KEY ("ownerId") REFERENCES "SalonOwner"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "DocumentUploadRequest"
ADD CONSTRAINT "DocumentUploadRequest_ownerId_fkey"
FOREIGN KEY ("ownerId") REFERENCES "SalonOwner"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "DocumentUploadRequest"
ADD CONSTRAINT "DocumentUploadRequest_tenantId_fkey"
FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "TenantDocument"
ADD CONSTRAINT "TenantDocument_uploadRequestId_fkey"
FOREIGN KEY ("uploadRequestId") REFERENCES "DocumentUploadRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;
