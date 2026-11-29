-- Properties application fee requests (manual tracking; online checkout later)

CREATE TYPE "PropertyApplicationFeeStatus" AS ENUM ('DRAFT', 'REQUESTED', 'PAID', 'WAIVED', 'CANCELLED');

CREATE TABLE "PropertyApplicationFee" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "unitId" TEXT,
    "applicantName" VARCHAR(200) NOT NULL,
    "applicantEmail" VARCHAR(320) NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "status" "PropertyApplicationFeeStatus" NOT NULL DEFAULT 'REQUESTED',
    "note" VARCHAR(500),
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),
    "waivedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PropertyApplicationFee_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PropertyApplicationFee_ownerId_status_requestedAt_idx" ON "PropertyApplicationFee"("ownerId", "status", "requestedAt");
CREATE INDEX "PropertyApplicationFee_propertyId_status_idx" ON "PropertyApplicationFee"("propertyId", "status");

ALTER TABLE "PropertyApplicationFee" ADD CONSTRAINT "PropertyApplicationFee_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "SalonOwner"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PropertyApplicationFee" ADD CONSTRAINT "PropertyApplicationFee_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "ManagedProperty"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PropertyApplicationFee" ADD CONSTRAINT "PropertyApplicationFee_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "PropertyUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
