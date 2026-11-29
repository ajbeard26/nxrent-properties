import "server-only";
import { prisma } from "@/lib/prisma";
import { getAiSupportConfig } from "@/lib/ai-support/config";
import { estimateCostCents } from "@/lib/ai-support/cost";


function utcDay(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export async function getMonthUsageCents(now = new Date()): Promise<number> {
  const start = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
  const rows = await prisma.aiUsageDaily.findMany({
    where: { day: { gte: start } },
    select: { estimatedCostCents: true },
  });
  return rows.reduce((sum, r) => sum + r.estimatedCostCents, 0);
}

export async function isAiBudgetExceeded(): Promise<{ exceeded: boolean; usedCents: number; budgetCents: number }> {
  const cfg = await getAiSupportConfig();
  const usedCents = await getMonthUsageCents();
  const budgetCents = cfg.monthlyBudgetCents;
  if (budgetCents <= 0) return { exceeded: false, usedCents, budgetCents };
  return { exceeded: usedCents >= budgetCents, usedCents, budgetCents };
}

export async function recordAiUsage(opts: {
  tokensIn: number;
  tokensOut: number;
  conversationId?: string;
}): Promise<void> {
  const tokensIn = Math.max(0, Math.floor(opts.tokensIn));
  const tokensOut = Math.max(0, Math.floor(opts.tokensOut));
  const cost = estimateCostCents(tokensIn, tokensOut);
  const day = utcDay();

  await prisma.aiUsageDaily.upsert({
    where: { day },
    create: {
      day,
      tokensIn,
      tokensOut,
      estimatedCostCents: cost,
      requestCount: 1,
    },
    update: {
      tokensIn: { increment: tokensIn },
      tokensOut: { increment: tokensOut },
      estimatedCostCents: { increment: cost },
      requestCount: { increment: 1 },
    },
  });

  if (opts.conversationId) {
    await prisma.aiSupportConversation.update({
      where: { id: opts.conversationId },
      data: {
        tokenUsageIn: { increment: tokensIn },
        tokenUsageOut: { increment: tokensOut },
        estimatedCostCents: { increment: cost },
      },
    });
  }

  void import("@/lib/ai-support/budget-alert")
    .then(({ maybeSendAiBudgetAlert }) => maybeSendAiBudgetAlert())
    .catch(() => {});
}

export async function getAiUsageSummary() {
  const cfg = await getAiSupportConfig();
  const usedCents = await getMonthUsageCents();
  const recent = await prisma.aiUsageDaily.findMany({
    orderBy: { day: "desc" },
    take: 30,
  });
  return {
    monthUsedCents: usedCents,
    monthlyBudgetCents: cfg.monthlyBudgetCents,
    remainingCents: Math.max(0, cfg.monthlyBudgetCents - usedCents),
    recentDays: recent,
  };
}
