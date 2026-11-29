-- AlterTable
ALTER TABLE "AiSupportConversation" ADD COLUMN "visitorIp" VARCHAR(64);
ALTER TABLE "AiSupportConversation" ADD COLUMN "userAgent" VARCHAR(512);
ALTER TABLE "AiSupportConversation" ADD COLUMN "visitorCountry" VARCHAR(8);
ALTER TABLE "AiSupportConversation" ADD COLUMN "pageUrl" VARCHAR(500);

-- CreateIndex
CREATE INDEX "AiSupportConversation_visitorIp_idx" ON "AiSupportConversation"("visitorIp");
