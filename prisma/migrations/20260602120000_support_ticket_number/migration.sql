-- Support ticket display numbers + email log ticket link for reply threading.

ALTER TABLE "SupportTicket" ADD COLUMN IF NOT EXISTS "ticketNumber" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "SupportTicket_ticketNumber_key" ON "SupportTicket"("ticketNumber");

CREATE INDEX IF NOT EXISTS "SupportTicket_ticketNumber_idx" ON "SupportTicket"("ticketNumber");

ALTER TABLE "EmailLog" ADD COLUMN IF NOT EXISTS "relatedTicketId" TEXT;

-- Backfill ticket numbers: YY-NNNN by calendar-year creation order.
WITH numbered AS (
  SELECT
    id,
    TO_CHAR("createdAt", 'YY') || '-' || LPAD(
      ROW_NUMBER() OVER (
        PARTITION BY EXTRACT(YEAR FROM "createdAt" AT TIME ZONE 'UTC')
        ORDER BY "createdAt"
      )::text,
      4,
      '0'
    ) AS num
  FROM "SupportTicket"
  WHERE "ticketNumber" IS NULL
)
UPDATE "SupportTicket" AS t
SET "ticketNumber" = n.num
FROM numbered AS n
WHERE t.id = n.id;
