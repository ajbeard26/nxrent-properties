-- Property tenant tickets (maintenance / support requests).

CREATE TYPE "PropertyTicketStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED');
CREATE TYPE "PropertyTicketPriority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT');
CREATE TYPE "PropertyTicketCategory" AS ENUM ('MAINTENANCE', 'LEASE', 'PAYMENT', 'NOISE', 'OTHER');

CREATE TABLE "PropertyTicket" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "unitId" TEXT,
    "leaseId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "subject" VARCHAR(200) NOT NULL,
    "body" TEXT NOT NULL,
    "category" "PropertyTicketCategory" NOT NULL DEFAULT 'MAINTENANCE',
    "priority" "PropertyTicketPriority" NOT NULL DEFAULT 'NORMAL',
    "status" "PropertyTicketStatus" NOT NULL DEFAULT 'OPEN',
    "resolvedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PropertyTicket_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PropertyTicketReply" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "authorKind" VARCHAR(16) NOT NULL,
    "authorUserId" TEXT,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PropertyTicketReply_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PropertyTicket_ownerId_status_createdAt_idx" ON "PropertyTicket"("ownerId", "status", "createdAt");
CREATE INDEX "PropertyTicket_propertyId_status_createdAt_idx" ON "PropertyTicket"("propertyId", "status", "createdAt");
CREATE INDEX "PropertyTicket_tenantId_createdAt_idx" ON "PropertyTicket"("tenantId", "createdAt");
CREATE INDEX "PropertyTicket_leaseId_createdAt_idx" ON "PropertyTicket"("leaseId", "createdAt");
CREATE INDEX "PropertyTicketReply_ticketId_createdAt_idx" ON "PropertyTicketReply"("ticketId", "createdAt");

ALTER TABLE "PropertyTicket" ADD CONSTRAINT "PropertyTicket_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "SalonOwner"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PropertyTicket" ADD CONSTRAINT "PropertyTicket_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "ManagedProperty"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PropertyTicket" ADD CONSTRAINT "PropertyTicket_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "PropertyUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PropertyTicket" ADD CONSTRAINT "PropertyTicket_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "PropertyLease"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PropertyTicket" ADD CONSTRAINT "PropertyTicket_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "PropertyTenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PropertyTicketReply" ADD CONSTRAINT "PropertyTicketReply_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "PropertyTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;
