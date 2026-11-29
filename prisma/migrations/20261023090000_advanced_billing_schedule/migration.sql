-- Additive and nullable: existing renter schedules continue to use the legacy billing fields.
ALTER TABLE "Tenant" ADD COLUMN "billingScheduleConfig" JSONB;
