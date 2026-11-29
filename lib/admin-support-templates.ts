export type AdminSupportTemplate = {
  id: string;
  title: string;
  body: string;
  builtIn?: boolean;
  updatedAt?: string;
};

export const ADMIN_SUPPORT_TEMPLATES_CONFIG_KEY = "support.replyTemplates";
const ADMIN_SUPPORT_LOCAL_TEMPLATES_KEY = "nxrent.admin.support.replyTemplates.v1";

export const ADMIN_SUPPORT_BUILTIN_TEMPLATES: AdminSupportTemplate[] = [
  {
    id: "builtin-ack",
    title: "Acknowledge & investigating",
    body: "Thanks for reaching out — we've received your message and are looking into this now. We'll update you as soon as we have next steps.",
    builtIn: true,
  },
  {
    id: "builtin-more-info",
    title: "Need more detail",
    body: "Thanks for the report. To help us resolve this quickly, could you share:\n\n1. What you were trying to do\n2. What you expected to happen\n3. What you saw instead (screenshot welcome)\n\nWe'll jump on it as soon as we have those details.",
    builtIn: true,
  },
  {
    id: "builtin-resolved",
    title: "Resolved / closing",
    body: "This should now be fixed on your side. Please try again and reply if anything still looks off — otherwise we'll close this ticket. Thanks for your patience.",
    builtIn: true,
  },
  {
    id: "builtin-billing",
    title: "Billing follow-up",
    body: "Thanks for writing about billing. We're reviewing the account details related to this request and will confirm the outcome shortly. If you have an invoice number or date handy, feel free to reply with it.",
    builtIn: true,
  },
];

export function createAdminSupportTemplateId() {
  return `tpl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeAdminSupportTemplate(
  row: unknown,
): AdminSupportTemplate | null {
  if (!row || typeof row !== "object") return null;
  const candidate = row as Record<string, unknown>;
  const id = typeof candidate.id === "string" ? candidate.id.trim() : "";
  const title = typeof candidate.title === "string" ? candidate.title.trim() : "";
  const body = typeof candidate.body === "string" ? candidate.body : "";
  if (!id || !title || !body.trim()) return null;
  if (id.startsWith("builtin-")) return null;
  return {
    id,
    title: title.slice(0, 120),
    body: body.slice(0, 6000),
    builtIn: false,
    updatedAt:
      typeof candidate.updatedAt === "string" ? candidate.updatedAt : undefined,
  };
}

export function mergeAdminSupportTemplates(custom: AdminSupportTemplate[]) {
  const seen = new Set<string>();
  const out: AdminSupportTemplate[] = [];
  for (const row of [...ADMIN_SUPPORT_BUILTIN_TEMPLATES, ...custom]) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    out.push(row);
  }
  return out;
}

export function readLocalAdminSupportTemplates(): AdminSupportTemplate[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(ADMIN_SUPPORT_LOCAL_TEMPLATES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeAdminSupportTemplate)
      .filter((row): row is AdminSupportTemplate => Boolean(row));
  } catch {
    return [];
  }
}

export function clearLocalAdminSupportTemplates() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(ADMIN_SUPPORT_LOCAL_TEMPLATES_KEY);
}
