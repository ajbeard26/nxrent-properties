import "server-only";
import { prisma } from "@/lib/prisma";
import type { AiSupportConversation } from "@/generated/prisma/client";

export async function loadConversationForActor(opts: {
  conversationId: string;
  userId?: string | null;
  visitorKey?: string | null;
  isAdmin?: boolean;
}): Promise<AiSupportConversation | null> {
  const convo = await prisma.aiSupportConversation.findUnique({
    where: { id: opts.conversationId },
  });
  if (!convo) return null;
  if (opts.isAdmin) return convo;
  if (opts.userId && convo.sessionUserId === opts.userId) return convo;
  if (opts.visitorKey && convo.visitorKey && convo.visitorKey === opts.visitorKey) return convo;
  return null;
}
