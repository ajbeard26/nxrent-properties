DROP INDEX IF EXISTS "Tenant_suiteId_key";

CREATE INDEX IF NOT EXISTS "Tenant_suiteId_idx" ON "Tenant"("suiteId");
