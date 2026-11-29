import path from "path";
import { createWorker, OEM } from "tesseract.js";
import { normalizeTenantDocCategory, type TenantDocCategoryId } from "@/lib/tenant-doc-category";

export type DocumentOcrSuggestion = {
  category: TenantDocCategoryId | null;
  label: string | null;
  expiresAt: string | null;
  licenseNumber: string | null;
  holderName: string | null;
  confidence: number;
};

/** Merge OCR license number into a document label for vault storage. */
export function labelWithLicenseNumber(label: string | null | undefined, licenseNumber: string | null | undefined): string | null {
  const num = (licenseNumber || "").trim();
  const base = (label || "").trim() || null;
  if (!num) return base;
  if (!base) return `License #${num}`.slice(0, 200);
  if (base.includes(num)) return base.slice(0, 200);
  return `${base} · #${num}`.slice(0, 200);
}

function isoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) return null;
  return date.toISOString().slice(0, 10);
}

function extractDates(text: string): string[] {
  const out = new Set<string>();
  for (const match of text.matchAll(/\b(0?[1-9]|1[0-2])[\/-](0?[1-9]|[12]\d|3[01])[\/-]((?:19|20)\d{2})\b/g)) {
    const parsed = isoDate(Number(match[3]), Number(match[1]), Number(match[2]));
    if (parsed) out.add(parsed);
  }
  for (const match of text.matchAll(/\b((?:19|20)\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/g)) {
    const parsed = isoDate(Number(match[1]), Number(match[2]), Number(match[3]));
    if (parsed) out.add(parsed);
  }
  return [...out].sort();
}

function inferCategory(text: string): TenantDocCategoryId | null {
  const lower = text.toLowerCase();
  if (/certificate of insurance|general liability|policy number|insured/.test(lower)) return "INSURANCE";
  if (/continuing education|\bce\s*(?:hours?|credits?)\b|course completion/.test(lower)) return "CE";
  if (/cosmetolog|manicur|nail technician|esthetician|barber|massage therap|professional license|license no/.test(lower)) return "LICENSE";
  if (/w-?9|taxpayer identification/.test(lower)) return "W9_TAX";
  if (/lease agreement|rental agreement|licensor|licensee/.test(lower)) return "LEASE";
  return normalizeTenantDocCategory(null);
}

function inferLabel(text: string, category: TenantDocCategoryId | null): string | null {
  const lower = text.toLowerCase();
  if (category === "LICENSE") {
    if (/manicur|nail technician/.test(lower)) return "Manicurist / nail technician license";
    if (/esthetician|aesthetician/.test(lower)) return "Esthetician license";
    if (/barber/.test(lower)) return "Barber license";
    if (/massage therap/.test(lower)) return "Massage therapy license";
    if (/hair designer/.test(lower)) return "Hair designer license";
    if (/cosmetolog/.test(lower)) return "Cosmetology license";
    return "Professional license";
  }
  if (category === "INSURANCE") return "Certificate of insurance";
  if (category === "CE") return "Continuing education record";
  return null;
}

function extractDocumentOcrSuggestions(text: string, confidence: number): DocumentOcrSuggestion {
  const category = inferCategory(text);
  const dates = extractDates(text);
  const expiryLine = text
    .split(/\r?\n/)
    .find((line) => /expir|valid (?:until|through)|renewal date/i.test(line));
  const expiryDates = expiryLine ? extractDates(expiryLine) : [];
  const futureDates = dates.filter((date) => new Date(`${date}T23:59:59Z`).getTime() >= Date.now());
  const licenseNumber = text.match(/(?:license|credential|certificate)\s*(?:no\.?|number|#)\s*[:#-]?\s*([A-Z0-9-]{4,24})/i)?.[1] ?? null;
  const holderName = text.match(/(?:name|licensee|insured)\s*[:#-]\s*([A-Z][A-Za-z' -]{3,80})/i)?.[1]?.trim() ?? null;
  return {
    category,
    label: inferLabel(text, category),
    expiresAt: expiryDates.at(-1) ?? futureDates.at(-1) ?? dates.at(-1) ?? null,
    licenseNumber,
    holderName,
    confidence: Math.max(0, Math.min(100, Math.round(confidence))),
  };
}

export async function recognizeDocumentImage(buffer: Buffer) {
  const worker = await createWorker("eng", OEM.LSTM_ONLY, {
    langPath: path.join(process.cwd(), "node_modules", "@tesseract.js-data", "eng", "4.0.0"),
    cacheMethod: "none",
    gzip: true,
  });
  try {
    const result = await worker.recognize(buffer);
    const text = result.data.text.trim().slice(0, 20_000);
    return { text, suggestion: extractDocumentOcrSuggestions(text, result.data.confidence) };
  } finally {
    await worker.terminate();
  }
}
