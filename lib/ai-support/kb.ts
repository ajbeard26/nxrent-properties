import "server-only";
import { prisma } from "@/lib/prisma";
import type { AiKnowledgeCategory } from "@/generated/prisma/client";
import { SUPPORT_HELP_ARTICLES } from "@/app/support/_components/support-help-content";

function mapTopicToCategory(topic: string, category: string): AiKnowledgeCategory {
  if (category === "BILLING") return "BILLING";
  if (topic === "collections" || topic === "benefits") return "PAYMENTS";
  if (topic === "renters" || topic === "portal") return "RENTERS";
  if (topic === "locations" || topic === "waitlist") return "SALON_MANAGEMENT";
  if (topic === "settings" || topic === "documents") return "ACCOUNT_SETTINGS";
  if (topic === "technical" || topic === "maintenance" || topic === "inbox") return "TROUBLESHOOTING";
  return "GETTING_STARTED";
}

export async function ensureAiKnowledgeSeeded(): Promise<number> {
  const count = await prisma.aiKnowledgeArticle.count();
  if (count > 0) return count;

  let sort = 0;
  for (const article of SUPPORT_HELP_ARTICLES) {
    const category = mapTopicToCategory(article.topic, article.category);
    // Enrich Stripe/Square categories when keywords match
    const blob = `${article.title} ${article.keywords?.join(" ") || ""} ${article.body}`.toLowerCase();
    let cat = category;
    if (blob.includes("stripe")) cat = "STRIPE";
    else if (blob.includes("square")) cat = "SQUARE";
    else if (blob.includes("payout")) cat = "PAYOUTS";

    await prisma.aiKnowledgeArticle.create({
      data: {
        slug: article.id.slice(0, 120),
        category: cat,
        title: article.title.slice(0, 240),
        body: article.body,
        published: true,
        sortOrder: sort++,
      },
    });
  }
  return SUPPORT_HELP_ARTICLES.length;
}

export async function searchKnowledgeArticles(query: string, limit = 5) {
  await ensureAiKnowledgeSeeded();
  const q = query.trim().toLowerCase();
  if (!q) {
    return prisma.aiKnowledgeArticle.findMany({
      where: { published: true },
      orderBy: [{ sortOrder: "asc" }, { updatedAt: "desc" }],
      take: limit,
    });
  }
  const words = q.split(/\s+/).filter((w) => w.length > 2).slice(0, 8);
  const articles = await prisma.aiKnowledgeArticle.findMany({
    where: { published: true },
    orderBy: [{ sortOrder: "asc" }, { updatedAt: "desc" }],
    take: 80,
  });
  const scored = articles
    .map((a) => {
      const hay = `${a.title} ${a.body} ${a.category}`.toLowerCase();
      let score = 0;
      if (hay.includes(q)) score += 10;
      for (const w of words) {
        if (hay.includes(w)) score += 2;
        if (a.title.toLowerCase().includes(w)) score += 3;
      }
      return { a, score };
    })
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score)
    .slice(0, limit)
    .map((x) => x.a);
  return scored.length ? scored : articles.slice(0, Math.min(3, limit));
}

export function formatKbForPrompt(
  articles: { title: string; body: string; category: string; slug: string }[],
): string {
  if (!articles.length) return "No knowledge-base articles matched.";
  return articles
    .map(
      (a, i) =>
        `[${i + 1}] (${a.category} / ${a.slug}) ${a.title}\n${a.body.slice(0, 1200)}`,
    )
    .join("\n\n---\n\n");
}
