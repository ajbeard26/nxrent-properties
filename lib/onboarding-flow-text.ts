import type { OwnerOnboardingSection } from "./owner-onboarding";

/** Stable key for persisting renter text answers (task id + resource id from owner flow JSON). */
export function flowTextResponseKey(taskId: string, resourceId: string): string {
  return `${taskId}:${resourceId}`;
}

function allowedFlowTextKeysFromFlow(flow: OwnerOnboardingSection[]): Set<string> {
  const keys = new Set<string>();
  for (const sec of flow) {
    for (const t of sec.tasks) {
      for (const r of t.resources) {
        if (r.kind === "text") keys.add(flowTextResponseKey(t.id, r.id));
      }
    }
  }
  return keys;
}

/** Keep only keys that match current flow text resources. Values are trimmed; max length per field. */
export function filterFlowTextPatchForFlow(
  flow: OwnerOnboardingSection[],
  raw: unknown,
): Record<string, string> {
  const allowed = allowedFlowTextKeysFromFlow(flow);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!allowed.has(k)) continue;
    if (typeof v !== "string") continue;
    out[k] = v.slice(0, 8000);
  }
  return out;
}

export function parseFlowTextResponses(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof k !== "string" || !k.trim()) continue;
    if (typeof v !== "string") continue;
    const t = v.trim();
    if (!t) continue;
    out[k.trim().slice(0, 120)] = t.slice(0, 8000);
  }
  return out;
}

export function mergeFlowTextResponses(
  prev: Record<string, string>,
  patch: Record<string, string>,
): Record<string, string> {
  const next = { ...prev };
  for (const [k, v] of Object.entries(patch)) {
    if (!k.trim()) continue;
    const t = v.trim();
    if (!t) delete next[k];
    else next[k] = t.slice(0, 8000);
  }
  return next;
}
