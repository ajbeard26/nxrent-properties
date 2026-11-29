-- Photos on Properties tickets.

CREATE TABLE "PropertyTicketAttachment" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "mimeType" VARCHAR(64) NOT NULL,
    "fileName" VARCHAR(200) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "uploadedBy" VARCHAR(16) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PropertyTicketAttachment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PropertyTicketAttachment_ticketId_createdAt_idx"
  ON "PropertyTicketAttachment"("ticketId", "createdAt");

ALTER TABLE "PropertyTicketAttachment"
  ADD CONSTRAINT "PropertyTicketAttachment_ticketId_fkey"
  FOREIGN KEY ("ticketId") REFERENCES "PropertyTicket"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
