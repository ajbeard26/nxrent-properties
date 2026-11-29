import "server-only";
import { openAiSupportComplete } from "@/lib/ai-support/openai-client";

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

/** Owner workspace copilots — shared OpenAI client (env key never exposed). */
export async function adminOpenaiChat(messages: ChatMessage[], maxTokens = 900): Promise<string> {
  const result = await openAiSupportComplete(messages, { maxOutputTokens: maxTokens, temperature: 0.35 });
  return result.text;
}
