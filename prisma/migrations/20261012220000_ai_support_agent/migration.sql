-- CreateEnum
CREATE TYPE "AiSupportConversationStatus" AS ENUM ('AI_ACTIVE', 'HUMAN_ACTIVE', 'RESOLVED', 'ESCALATED');

-- CreateEnum
CREATE TYPE "AiSupportMessageRole" AS ENUM ('USER', 'ASSISTANT', 'SYSTEM', 'AGENT', 'TOOL');

-- CreateEnum
CREATE TYPE "AiKnowledgeCategory" AS ENUM ('GETTING_STARTED', 'SALON_MANAGEMENT', 'RENTERS', 'PAYMENTS', 'PAYOUTS', 'STRIPE', 'SQUARE', 'BILLING', 'ACCOUNT_SETTINGS', 'TROUBLESHOOTING');

-- CreateTable
CREATE TABLE "AiSupportConversation" (
    "id" TEXT NOT NULL,
    "visitorKey" VARCHAR(64),
    "sessionUserId" TEXT,
    "ownerId" TEXT,
    "status" "AiSupportConversationStatus" NOT NULL DEFAULT 'AI_ACTIVE',
    "supportTicketId" TEXT,
    "guidedTopic" VARCHAR(80),
    "summary" TEXT,
    "tokenUsageIn" INTEGER NOT NULL DEFAULT 0,
    "tokenUsageOut" INTEGER NOT NULL DEFAULT 0,
    "estimatedCostCents" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiSupportConversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiSupportMessage" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "role" "AiSupportMessageRole" NOT NULL,
    "body" TEXT NOT NULL,
    "meta" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiSupportMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiKnowledgeArticle" (
    "id" TEXT NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "category" "AiKnowledgeCategory" NOT NULL,
    "title" VARCHAR(240) NOT NULL,
    "body" TEXT NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiKnowledgeArticle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiUsageDaily" (
    "id" TEXT NOT NULL,
    "day" VARCHAR(10) NOT NULL,
    "tokensIn" INTEGER NOT NULL DEFAULT 0,
    "tokensOut" INTEGER NOT NULL DEFAULT 0,
    "estimatedCostCents" INTEGER NOT NULL DEFAULT 0,
    "requestCount" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiUsageDaily_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AiSupportConversation_status_updatedAt_idx" ON "AiSupportConversation"("status", "updatedAt");
CREATE INDEX "AiSupportConversation_ownerId_updatedAt_idx" ON "AiSupportConversation"("ownerId", "updatedAt");
CREATE INDEX "AiSupportConversation_sessionUserId_updatedAt_idx" ON "AiSupportConversation"("sessionUserId", "updatedAt");
CREATE INDEX "AiSupportConversation_visitorKey_updatedAt_idx" ON "AiSupportConversation"("visitorKey", "updatedAt");
CREATE INDEX "AiSupportConversation_supportTicketId_idx" ON "AiSupportConversation"("supportTicketId");
CREATE INDEX "AiSupportMessage_conversationId_createdAt_idx" ON "AiSupportMessage"("conversationId", "createdAt");
CREATE UNIQUE INDEX "AiKnowledgeArticle_slug_key" ON "AiKnowledgeArticle"("slug");
CREATE INDEX "AiKnowledgeArticle_category_published_sortOrder_idx" ON "AiKnowledgeArticle"("category", "published", "sortOrder");
CREATE INDEX "AiKnowledgeArticle_published_updatedAt_idx" ON "AiKnowledgeArticle"("published", "updatedAt");
CREATE UNIQUE INDEX "AiUsageDaily_day_key" ON "AiUsageDaily"("day");
CREATE INDEX "AiUsageDaily_day_idx" ON "AiUsageDaily"("day");

-- AddForeignKey
ALTER TABLE "AiSupportConversation" ADD CONSTRAINT "AiSupportConversation_sessionUserId_fkey" FOREIGN KEY ("sessionUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AiSupportConversation" ADD CONSTRAINT "AiSupportConversation_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "SalonOwner"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AiSupportConversation" ADD CONSTRAINT "AiSupportConversation_supportTicketId_fkey" FOREIGN KEY ("supportTicketId") REFERENCES "SupportTicket"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AiSupportMessage" ADD CONSTRAINT "AiSupportMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AiSupportConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
