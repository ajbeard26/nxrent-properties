import "server-only";
import { prisma } from "@/lib/prisma";

function utcMonthStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
}

export type AiSupportOpsMetrics = {
  monthStartedUtc: string;
  conversationsStarted: number;
  resolvedCount: number;
  escalatedCount: number;
  resolveRatePct: number;
  escalateRatePct: number;
  feedbackCount: number;
  helpfulYes: number;
  helpfulNo: number;
  helpfulRatePct: number;
  needsStaffReply: number;
  openConversations: number;
};

async function countAiConversationsNeedingStaffReply(): Promise<number> {
  const rows = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(*)::bigint AS count
    FROM "AiSupportConversation" c
    INNER JOIN LATERAL (
      SELECT m."role"
      FROM "AiSupportMessage" m
      WHERE m."conversationId" = c.id
      ORDER BY m."createdAt" DESC
      LIMIT 1
    ) last_msg ON true
    WHERE c.status = 'HUMAN_ACTIVE'
      AND last_msg."role" = 'USER'
  `;
  return Number(rows[0]?.count ?? 0);
}

export async function getAiSupportOpsMetrics(now = new Date()): Promise<AiSupportOpsMetrics> {
  const monthStart = utcMonthStart(now);

  const [
    conversationsStarted,
    resolvedCount,
    escalatedCount,
    feedbackCount,
    helpfulYes,
    helpfulNo,
    needsStaffReply,
    openConversations,
  ] = await Promise.all([
    prisma.aiSupportConversation.count({ where: { createdAt: { gte: monthStart } } }),
    prisma.aiSupportConversation.count({
      where: { createdAt: { gte: monthStart }, status: "RESOLVED" },
    }),
    prisma.aiSupportConversation.count({
      where: { createdAt: { gte: monthStart }, supportTicketId: { not: null } },
    }),
    prisma.aiSupportConversation.count({
      where: { createdAt: { gte: monthStart }, feedbackAt: { not: null } },
    }),
    prisma.aiSupportConversation.count({
      where: { createdAt: { gte: monthStart }, helpful: true },
    }),
    prisma.aiSupportConversation.count({
      where: { createdAt: { gte: monthStart }, helpful: false },
    }),
    countAiConversationsNeedingStaffReply(),
    prisma.aiSupportConversation.count({
      where: { status: { in: ["AI_ACTIVE", "HUMAN_ACTIVE", "ESCALATED"] } },
    }),
  ]);

  const resolveRatePct =
    conversationsStarted > 0 ? Math.round((resolvedCount / conversationsStarted) * 100) : 0;
  const escalateRatePct =
    conversationsStarted > 0 ? Math.round((escalatedCount / conversationsStarted) * 100) : 0;
  const helpfulRatePct =
    feedbackCount > 0 ? Math.round((helpfulYes / feedbackCount) * 100) : 0;

  return {
    monthStartedUtc: monthStart.toISOString(),
    conversationsStarted,
    resolvedCount,
    escalatedCount,
    resolveRatePct,
    escalateRatePct,
    feedbackCount,
    helpfulYes,
    helpfulNo,
    helpfulRatePct,
    needsStaffReply,
    openConversations,
  };
}
