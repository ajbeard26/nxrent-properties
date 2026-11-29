import type { BillingCadence } from "@/generated/prisma/client";

const TENANT_IMPORT_TEMPLATE_HEADERS = [
  "name",
  "email",
  "phone",
  "monthly_rent",
  "location",
  "suite",
  "billing_cadence",
  "move_in_date",
] as const;

export type TenantImportRow = {
  rowNumber: number;
  name: string;
  email: string | null;
  phone: string | null;
  monthlyRent: number;
  locationName: string | null;
  suiteName: string | null;
  billingCadence: BillingCadence;
  moveInDate: Date | null;
};

type TenantImportRowError = {
  rowNumber: number;
  message: string;
};

/** Parse CSV text into rows (handles quoted fields and UTF-8 BOM). */
function parseCsvText(raw: string): string[][] {
  const text = raw.replace(/^\uFEFF/, "").trim();
  if (!text) return [];

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n" || (ch === "\r" && next === "\n")) {
      row.push(cell.trim());
      cell = "";
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      if (ch === "\r") i += 1;
    } else if (ch !== "\r") {
      cell += ch;
    }
  }

  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);

  return rows;
}

const HEADER_ALIASES: Record<string, keyof Omit<TenantImportRow, "rowNumber">> = {
  name: "name",
  full_name: "name",
  renter_name: "name",
  tenant_name: "name",
  email: "email",
  email_address: "email",
  phone: "phone",
  mobile: "phone",
  cell: "phone",
  monthly_rent: "monthlyRent",
  rent: "monthlyRent",
  rent_amount: "monthlyRent",
  location: "locationName",
  location_name: "locationName",
  suite: "suiteName",
  booth: "suiteName",
  unit: "suiteName",
  suite_name: "suiteName",
  billing_cadence: "billingCadence",
  cadence: "billingCadence",
  move_in_date: "moveInDate",
  move_in: "moveInDate",
};

const CADENCE_VALUES: BillingCadence[] = ["DAILY", "WEEKLY", "MONTHLY", "CUSTOM", "AUTO"];

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/\s+/g, "_");
}

function parseCadence(raw: string): BillingCadence {
  const s = raw.trim().toUpperCase();
  return CADENCE_VALUES.includes(s as BillingCadence) ? (s as BillingCadence) : "MONTHLY";
}

function parseDate(raw: string): Date | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(`${s}T12:00:00.000Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function buildTenantImportTemplateCsv(): string {
  const header = TENANT_IMPORT_TEMPLATE_HEADERS.join(",");
  const example =
    '"Jane Stylist",jane@example.com,555-0100,850,"Main Studio","Booth 3",MONTHLY,2026-06-01';
  return `${header}\n${example}\n`;
}

export function parseTenantImportCsv(csvText: string): {
  rows: TenantImportRow[];
  errors: TenantImportRowError[];
} {
  const table = parseCsvText(csvText);
  if (table.length === 0) {
    return { rows: [], errors: [{ rowNumber: 0, message: "CSV is empty." }] };
  }

  const headerRow = table[0].map(normalizeHeader);
  const colIndex = new Map<keyof Omit<TenantImportRow, "rowNumber">, number>();

  headerRow.forEach((h, idx) => {
    const key = HEADER_ALIASES[h];
    if (key && !colIndex.has(key)) colIndex.set(key, idx);
  });

  if (!colIndex.has("name")) {
    return {
      rows: [],
      errors: [{ rowNumber: 1, message: 'Missing required "name" column in header row.' }],
    };
  }

  const rows: TenantImportRow[] = [];
  const errors: TenantImportRowError[] = [];

  for (let i = 1; i < table.length; i += 1) {
    const line = table[i];
    const rowNumber = i + 1;
    const get = (key: keyof Omit<TenantImportRow, "rowNumber">) => {
      const idx = colIndex.get(key);
      return idx === undefined ? "" : String(line[idx] ?? "").trim();
    };

    const name = get("name").slice(0, 200);
    if (!name) {
      errors.push({ rowNumber, message: "Name is required." });
      continue;
    }

    const rentRaw = get("monthlyRent");
    let monthlyRent = 0;
    if (rentRaw) {
      const n = Number(rentRaw.replace(/[$,]/g, ""));
      if (!Number.isFinite(n) || n < 0) {
        errors.push({ rowNumber, message: `Invalid monthly_rent "${rentRaw}".` });
        continue;
      }
      monthlyRent = n;
    }

    const moveInRaw = get("moveInDate");
    const moveInDate = moveInRaw ? parseDate(moveInRaw) : null;
    if (moveInRaw && !moveInDate) {
      errors.push({ rowNumber, message: `Invalid move_in_date "${moveInRaw}" (use YYYY-MM-DD).` });
      continue;
    }

    const emailRaw = get("email");
    const email = emailRaw ? emailRaw.toLowerCase().slice(0, 255) : null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.push({ rowNumber, message: `Invalid email "${emailRaw}".` });
      continue;
    }

    rows.push({
      rowNumber,
      name,
      email,
      phone: get("phone") ? get("phone").slice(0, 40) : null,
      monthlyRent,
      locationName: get("locationName") || null,
      suiteName: get("suiteName") || null,
      billingCadence: parseCadence(get("billingCadence")),
      moveInDate,
    });
  }

  return { rows, errors };
}

export function normalizeDuplicateName(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}
