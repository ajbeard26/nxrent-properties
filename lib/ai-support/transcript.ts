export const AI_TRANSCRIPT_MARKER = "--- AI conversation transcript ---";

export type AiTranscriptTurn = {
  role: "ASSISTANT" | "USER" | "SYSTEM" | "AGENT";
  body: string;
};

const ROLE_RE = /^\[(ASSISTANT|USER|SYSTEM|AGENT)\]\s*/i;

function normalizeRole(raw: string): AiTranscriptTurn["role"] {
  const role = raw.toUpperCase();
  if (role === "USER") return "USER";
  if (role === "SYSTEM") return "SYSTEM";
  if (role === "AGENT") return "AGENT";
  return "ASSISTANT";
}

/** Split a dumped AI escalation body into an intro + chat turns. */
export function parseAiConversationTranscript(body: string): {
  intro: string;
  turns: AiTranscriptTurn[];
} | null {
  const raw = String(body || "");
  if (!raw.trim()) return null;
  const markerAt = raw.indexOf(AI_TRANSCRIPT_MARKER);
  const transcript = markerAt >= 0 ? raw.slice(markerAt + AI_TRANSCRIPT_MARKER.length).trim() : raw;
  const intro = markerAt >= 0 ? raw.slice(0, markerAt).trim() : "";
  if (!ROLE_RE.test(transcript.split("\n")[0] || "")) return null;

  const turns: AiTranscriptTurn[] = [];
  let current: AiTranscriptTurn | null = null;
  for (const line of transcript.split("\n")) {
    const match = ROLE_RE.exec(line);
    if (match) {
      if (current && current.body.trim()) turns.push(current);
      current = {
        role: normalizeRole(match[1] || "ASSISTANT"),
        body: line.slice(match[0].length),
      };
      continue;
    }
    if (current) current.body += `\n${line}`;
  }
  if (current && current.body.trim()) turns.push(current);
  if (!turns.length) return null;
  return { intro, turns };
}

export function formatAiTranscriptTurnAuthor(
  role: AiTranscriptTurn["role"],
  requesterName: string,
): { author: string; isStaff: boolean; isInternal: boolean } {
  if (role === "USER") return { author: requesterName, isStaff: false, isInternal: false };
  if (role === "AGENT") return { author: "Support", isStaff: true, isInternal: false };
  if (role === "SYSTEM") return { author: "System", isStaff: true, isInternal: true };
  return { author: "NXRENT Assistant", isStaff: true, isInternal: true };
}
