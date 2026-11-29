/**
 * Owner-defined application questions + missing-info / complete-application helpers.
 * Client-safe (no node: imports) — usable from owner UI and public apply form.
 */

export const APPLICATION_FORM_QUESTION_MAX = 12;
const APPLICATION_PUBLIC_TOKEN_TTL_DAYS = 14;

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export type ApplicationQuestionType = "text" | "yes_no" | "number";

export type ApplicationFormQuestion = {
  id: string;
  label: string;
  type: ApplicationQuestionType;
  required: boolean;
  enabled: boolean;
};

type ApplicationFieldCatalogItem = {
  key: string;
  label: string;
  kind: "preset" | "custom";
  type: ApplicationQuestionType | "date" | "email" | "phone";
};

const PRESET_APPLICATION_FIELDS: ApplicationFieldCatalogItem[] = [
  { key: "email", label: "Email", kind: "preset", type: "email" },
  { key: "phone", label: "Phone", kind: "preset", type: "phone" },
  { key: "suitePreference", label: "Workspace preference", kind: "preset", type: "text" },
  { key: "desiredStart", label: "Desired start date", kind: "preset", type: "date" },
  { key: "applicationBusinessName", label: "Business name", kind: "preset", type: "text" },
  { key: "applicationSpecialty", label: "Specialty", kind: "preset", type: "text" },
  { key: "applicationExperienceYears", label: "Years of experience", kind: "preset", type: "number" },
  { key: "applicationLicenseNumber", label: "License number", kind: "preset", type: "text" },
  { key: "applicationLicenseState", label: "License state / province", kind: "preset", type: "text" },
  { key: "applicationMonthlyBudget", label: "Monthly budget", kind: "preset", type: "number" },
];

const PRESET_KEYS = new Set(PRESET_APPLICATION_FIELDS.map((f) => f.key));

export function mintApplicationPublicToken(): string {
  return randomHex(24);
}

export function applicationPublicExpiresAt(from = new Date()): Date {
  const d = new Date(from);
  d.setDate(d.getDate() + APPLICATION_PUBLIC_TOKEN_TTL_DAYS);
  return d;
}

export function isValidApplicationPublicTokenFormat(token: string): boolean {
  return /^[a-f0-9]{32,64}$/i.test(String(token || "").trim());
}

function newQuestionId(): string {
  return `q_${randomHex(6)}`;
}

export function normalizeApplicationFormQuestions(raw: unknown): ApplicationFormQuestion[] {
  if (!Array.isArray(raw)) return [];
  const out: ApplicationFormQuestion[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    const label = String(row.label || "")
      .trim()
      .slice(0, 160);
    if (!label) continue;
    const typeRaw = String(row.type || "text").trim().toLowerCase();
    const type: ApplicationQuestionType =
      typeRaw === "yes_no" || typeRaw === "yesno" || typeRaw === "boolean"
        ? "yes_no"
        : typeRaw === "number"
          ? "number"
          : "text";
    const idRaw = String(row.id || "").trim();
    const id = /^q_[a-z0-9]{6,24}$/i.test(idRaw) ? idRaw : newQuestionId();
    out.push({
      id,
      label,
      type,
      required: Boolean(row.required),
      enabled: row.enabled === undefined ? true : Boolean(row.enabled),
    });
    if (out.length >= APPLICATION_FORM_QUESTION_MAX) break;
  }
  return out;
}

export function fieldCatalogForOwner(questions: ApplicationFormQuestion[]): ApplicationFieldCatalogItem[] {
  const custom = questions
    .filter((q) => q.enabled)
    .map((q) => ({
      key: q.id,
      label: q.label,
      kind: "custom" as const,
      type: q.type,
    }));
  return [...PRESET_APPLICATION_FIELDS, ...custom];
}

export function normalizeRequestedFields(
  raw: unknown,
  questions: ApplicationFormQuestion[],
): string[] {
  const allowed = new Set(fieldCatalogForOwner(questions).map((f) => f.key));
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    const key = String(item || "").trim();
    if (!key || !allowed.has(key) || out.includes(key)) continue;
    out.push(key);
  }
  return out;
}

export function labelsForRequestedFields(
  fields: string[],
  questions: ApplicationFormQuestion[],
): string[] {
  const catalog = fieldCatalogForOwner(questions);
  const map = new Map(catalog.map((f) => [f.key, f.label]));
  return fields.map((key) => map.get(key) || key);
}

/** Document types an owner can request from a waitlist prospect (stored in workspace Documents). */
export const WAITLIST_REQUESTABLE_DOCS = [
  { key: "doc_license", label: "Professional license", category: "LICENSE" },
  { key: "doc_insurance", label: "Liability insurance / COI", category: "INSURANCE" },
  { key: "doc_id", label: "Government ID", category: "OTHER" },
  { key: "doc_resume", label: "Resume / portfolio", category: "OTHER" },
  { key: "doc_contract", label: "Signed agreement", category: "CONTRACT" },
  { key: "doc_other", label: "Other supporting document", category: "OTHER" },
] as const;

type WaitlistRequestedDoc = {
  key: string;
  label: string;
  category: string;
};

const WAITLIST_DOC_BY_KEY: Map<string, WaitlistRequestedDoc> = new Map(
  WAITLIST_REQUESTABLE_DOCS.map((d) => [d.key, { key: d.key, label: d.label, category: d.category }]),
);

export function normalizeRequestedDocs(raw: unknown): WaitlistRequestedDoc[] {
  if (!Array.isArray(raw)) return [];
  const out: WaitlistRequestedDoc[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item === "string") {
      const preset = WAITLIST_DOC_BY_KEY.get(item.trim());
      if (preset && !seen.has(preset.key)) {
        seen.add(preset.key);
        out.push({ ...preset });
      }
      continue;
    }
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    const key = String(row.key || "").trim();
    const preset = WAITLIST_DOC_BY_KEY.get(key);
    if (!preset || seen.has(preset.key)) continue;
    seen.add(preset.key);
    out.push({
      key: preset.key,
      label: typeof row.label === "string" && row.label.trim() ? row.label.trim().slice(0, 120) : preset.label,
      category: preset.category,
    });
  }
  return out;
}

export function labelsForRequestedDocs(docs: WaitlistRequestedDoc[]): string[] {
  return docs.map((d) => d.label);
}

type EntryApplicationSnapshot = {
  email?: string | null;
  phone?: string | null;
  suitePreference?: string | null;
  desiredStart?: Date | string | null;
  applicationBusinessName?: string | null;
  applicationSpecialty?: string | null;
  applicationExperienceYears?: number | null;
  applicationLicenseNumber?: string | null;
  applicationLicenseState?: string | null;
  applicationMonthlyBudget?: number | null;
  applicationAnswers?: Record<string, unknown> | null;
};

function isBlank(value: unknown): boolean {
  if (value == null) return true;
  if (typeof value === "string") return !value.trim();
  if (typeof value === "number") return !Number.isFinite(value);
  if (typeof value === "boolean") return false;
  return false;
}

function readEntryFieldValue(entry: EntryApplicationSnapshot, key: string): unknown {
  if (PRESET_KEYS.has(key)) {
    return (entry as Record<string, unknown>)[key];
  }
  const answers = entry.applicationAnswers && typeof entry.applicationAnswers === "object"
    ? entry.applicationAnswers
    : {};
  return (answers as Record<string, unknown>)[key];
}

export function missingFieldsForEntry(
  entry: EntryApplicationSnapshot,
  requestedFields: string[],
  questions: ApplicationFormQuestion[],
): string[] {
  const allowed = new Set(fieldCatalogForOwner(questions).map((f) => f.key));
  return requestedFields.filter((key) => allowed.has(key) && isBlank(readEntryFieldValue(entry, key)));
}

export function normalizeApplicationAnswers(
  raw: unknown,
  questions: ApplicationFormQuestion[],
): { ok: true; answers: Record<string, string | number | boolean | null> } | { ok: false; error: string } {
  const enabled = questions.filter((q) => q.enabled);
  const byId = new Map(enabled.map((q) => [q.id, q]));
  const source =
    raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const answers: Record<string, string | number | boolean | null> = {};

  for (const q of enabled) {
    if (!(q.id in source)) {
      if (q.required) return { ok: false, error: `Please answer: ${q.label}` };
      continue;
    }
    const value = source[q.id];
    if (value == null || value === "") {
      if (q.required) return { ok: false, error: `Please answer: ${q.label}` };
      answers[q.id] = null;
      continue;
    }
    if (q.type === "yes_no") {
      if (typeof value === "boolean") {
        answers[q.id] = value;
      } else {
        const s = String(value).trim().toLowerCase();
        if (s === "yes" || s === "true" || s === "1") answers[q.id] = true;
        else if (s === "no" || s === "false" || s === "0") answers[q.id] = false;
        else return { ok: false, error: `Choose yes or no for: ${q.label}` };
      }
      continue;
    }
    if (q.type === "number") {
      const n = typeof value === "number" ? value : Number(String(value).trim());
      if (!Number.isFinite(n)) return { ok: false, error: `Enter a number for: ${q.label}` };
      answers[q.id] = Math.round(n * 100) / 100;
      continue;
    }
    const text = String(value).trim().slice(0, 500);
    if (!text && q.required) return { ok: false, error: `Please answer: ${q.label}` };
    answers[q.id] = text || null;
  }

  // Ignore unknown keys silently
  void byId;
  return { ok: true, answers };
}

type PublicApplicationPresetPatch = {
  email?: string | null;
  phone?: string | null;
  suitePreference?: string | null;
  desiredStart?: Date | null;
  applicationBusinessName?: string | null;
  applicationSpecialty?: string | null;
  applicationExperienceYears?: number | null;
  applicationLicenseNumber?: string | null;
  applicationLicenseState?: string | null;
  applicationMonthlyBudget?: number | null;
};

export function parsePublicApplicationPresetBody(
  body: Record<string, unknown>,
  requestedFields: string[],
): { ok: true; patch: PublicApplicationPresetPatch } | { ok: false; error: string } {
  const wanted = new Set(requestedFields.filter((k) => PRESET_KEYS.has(k)));
  const patch: PublicApplicationPresetPatch = {};

  const takeText = (
    key:
      | "phone"
      | "suitePreference"
      | "applicationBusinessName"
      | "applicationSpecialty"
      | "applicationLicenseNumber"
      | "applicationLicenseState",
    max: number,
  ) => {
    if (!wanted.has(key) && body[key] === undefined) return;
    if (body[key] === undefined) return;
    const raw = body[key];
    if (raw == null || raw === "") {
      patch[key] = null;
      return;
    }
    patch[key] = String(raw).trim().slice(0, max) || null;
  };

  if (wanted.has("email") || body.email !== undefined) {
    const email = String(body.email ?? "").trim().toLowerCase().slice(0, 200);
    if (wanted.has("email") && !email) return { ok: false, error: "Email is required." };
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false, error: "Enter a valid email." };
    }
    if (body.email !== undefined || wanted.has("email")) patch.email = email || null;
  }

  takeText("phone", 40);
  takeText("suitePreference", 200);
  takeText("applicationBusinessName", 180);
  takeText("applicationSpecialty", 120);
  takeText("applicationLicenseNumber", 100);
  takeText("applicationLicenseState", 2);

  if (wanted.has("desiredStart") || body.desiredStart !== undefined) {
    const raw = body.desiredStart;
    if (raw == null || raw === "") {
      if (wanted.has("desiredStart")) return { ok: false, error: "Desired start date is required." };
      patch.desiredStart = null;
    } else {
      const d = new Date(String(raw));
      if (Number.isNaN(d.getTime())) return { ok: false, error: "Enter a valid start date." };
      patch.desiredStart = d;
    }
  }

  if (wanted.has("applicationExperienceYears") || body.applicationExperienceYears !== undefined) {
    const raw = body.applicationExperienceYears;
    if (raw == null || raw === "") {
      if (wanted.has("applicationExperienceYears")) {
        return { ok: false, error: "Years of experience is required." };
      }
      patch.applicationExperienceYears = null;
    } else {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0 || n > 80) {
        return { ok: false, error: "Enter years of experience between 0 and 80." };
      }
      patch.applicationExperienceYears = Math.round(n);
    }
  }

  if (wanted.has("applicationMonthlyBudget") || body.applicationMonthlyBudget !== undefined) {
    const raw = body.applicationMonthlyBudget;
    if (raw == null || raw === "") {
      if (wanted.has("applicationMonthlyBudget")) {
        return { ok: false, error: "Monthly budget is required." };
      }
      patch.applicationMonthlyBudget = null;
    } else {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) {
        return { ok: false, error: "Enter a valid monthly budget." };
      }
      patch.applicationMonthlyBudget = Math.round(n * 100) / 100;
    }
  }

  for (const key of wanted) {
    if (key === "email" && isBlank(patch.email)) return { ok: false, error: "Email is required." };
    if (key === "phone" && isBlank(patch.phone)) return { ok: false, error: "Phone is required." };
    if (key === "suitePreference" && isBlank(patch.suitePreference)) {
      return { ok: false, error: "Workspace preference is required." };
    }
    if (key === "applicationBusinessName" && isBlank(patch.applicationBusinessName)) {
      return { ok: false, error: "Business name is required." };
    }
    if (key === "applicationSpecialty" && isBlank(patch.applicationSpecialty)) {
      return { ok: false, error: "Specialty is required." };
    }
    if (key === "applicationLicenseNumber" && isBlank(patch.applicationLicenseNumber)) {
      return { ok: false, error: "License number is required." };
    }
    if (key === "applicationLicenseState" && isBlank(patch.applicationLicenseState)) {
      return { ok: false, error: "License state / province is required." };
    }
  }

  return { ok: true, patch };
}
