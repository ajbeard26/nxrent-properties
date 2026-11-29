import "server-only";
import OpenAI from "openai";
import { resolveOpenAiApiKey, resolveOpenAiModel } from "@/lib/ai-support/config";
import { redactSensitiveText } from "@/lib/ai-support/redact";

export type AiChatMessage = { role: "system" | "user" | "assistant"; content: string };

const DEFAULT_TIMEOUT_MS = 45_000;
const MAX_RETRIES = 2;

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function createOpenAiClient(): Promise<OpenAI> {
  const key = await resolveOpenAiApiKey();
  if (!key) {
    throw new Error("Missing OpenAI API key. Add it in Admin → AI Support, or set OPENAI_API_KEY.");
  }
  return new OpenAI({ apiKey: key, timeout: DEFAULT_TIMEOUT_MS, maxRetries: 0 });
}

function sanitizeMessages(messages: AiChatMessage[]): AiChatMessage[] {
  return messages.map((m) => ({
    role: m.role,
    content: redactSensitiveText(m.content).slice(0, m.role === "system" ? 12_000 : 6_000),
  }));
}

type OpenAiCompletionResult = {
  text: string;
  tokensIn: number;
  tokensOut: number;
  model: string;
};

/**
 * Prefer Responses API; fall back to chat.completions if the SDK/runtime rejects responses.
 */
export async function openAiSupportComplete(
  messages: AiChatMessage[],
  opts?: { maxOutputTokens?: number; temperature?: number },
): Promise<OpenAiCompletionResult> {
  const client = await createOpenAiClient();
  const model = await resolveOpenAiModel();
  const safe = sanitizeMessages(messages);
  const maxOutputTokens = opts?.maxOutputTokens ?? 700;
  const temperature = opts?.temperature ?? 0.3;

  let lastErr: unknown;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      try {
        const response = await client.responses.create({
          model,
          temperature,
          max_output_tokens: maxOutputTokens,
          input: safe.map((m) => ({
            role: m.role,
            content: m.content,
          })),
        });
        const text = (response.output_text || "").trim();
        if (!text) throw new Error("OpenAI returned empty content");
        const tokensIn = response.usage?.input_tokens ?? 0;
        const tokensOut = response.usage?.output_tokens ?? 0;
        return { text, tokensIn, tokensOut, model };
      } catch (responsesErr) {
        // Fallback for older accounts / models
        const completion = await client.chat.completions.create({
          model,
          temperature,
          max_tokens: maxOutputTokens,
          messages: safe,
        });
        const text = completion.choices[0]?.message?.content?.trim() || "";
        if (!text) throw responsesErr instanceof Error ? responsesErr : new Error("OpenAI returned empty content");
        return {
          text,
          tokensIn: completion.usage?.prompt_tokens ?? 0,
          tokensOut: completion.usage?.completion_tokens ?? 0,
          model,
        };
      }
    } catch (err) {
      lastErr = err;
      const status = typeof err === "object" && err && "status" in err ? Number((err as { status?: number }).status) : 0;
      const retryable = status === 429 || status >= 500 || status === 0;
      if (!retryable || attempt === MAX_RETRIES) break;
      await sleep(400 * (attempt + 1));
    }
  }
  const msg = lastErr instanceof Error ? lastErr.message : "OpenAI request failed";
  throw new Error(msg.slice(0, 400));
}

export async function* openAiSupportStream(
  messages: AiChatMessage[],
  opts?: { maxOutputTokens?: number; temperature?: number },
): AsyncGenerator<string, OpenAiCompletionResult, void> {
  // Streaming via chat.completions for broad compatibility; accumulate for usage estimate.
  const client = await createOpenAiClient();
  const model = await resolveOpenAiModel();
  const safe = sanitizeMessages(messages);
  const stream = await client.chat.completions.create({
    model,
    temperature: opts?.temperature ?? 0.3,
    max_tokens: opts?.maxOutputTokens ?? 700,
    messages: safe,
    stream: true,
    stream_options: { include_usage: true },
  });

  let text = "";
  let tokensIn = 0;
  let tokensOut = 0;
  for await (const chunk of stream) {
    const delta = chunk.choices[0]?.delta?.content || "";
    if (delta) {
      text += delta;
      yield delta;
    }
    if (chunk.usage) {
      tokensIn = chunk.usage.prompt_tokens ?? tokensIn;
      tokensOut = chunk.usage.completion_tokens ?? tokensOut;
    }
  }
  if (!text.trim()) throw new Error("OpenAI returned empty content");
  if (!tokensIn && !tokensOut) {
    // Approximate if usage missing
    tokensIn = Math.ceil(safe.reduce((n, m) => n + m.content.length, 0) / 4);
    tokensOut = Math.ceil(text.length / 4);
  }
  return { text: text.trim(), tokensIn, tokensOut, model };
}
