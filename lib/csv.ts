type CsvValue = string | number | boolean | null | undefined | Date;

function normalizeCell(value: CsvValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

/** Neutralize spreadsheet formula injection (=, +, -, @, tab). */
function neutralizeCsvFormula(raw: string): string {
  if (/^[=+\-@\t\r]/.test(raw)) return `'${raw}`;
  return raw;
}

export function escapeCsvCell(value: CsvValue): string {
  const raw = neutralizeCsvFormula(normalizeCell(value));
  const needsQuotes =
    raw.includes(",") || raw.includes('"') || raw.includes("\n") || raw.includes("\r");
  if (!needsQuotes) return raw;
  return `"${raw.replaceAll('"', '""')}"`;
}

export function toCsv<T extends Record<string, CsvValue>>(
  rows: T[],
  headers: Array<{ key: keyof T; label: string }>,
): string {
  const headerLine = headers.map((h) => escapeCsvCell(h.label)).join(",");
  const lines = rows.map((row) =>
    headers.map((h) => escapeCsvCell(row[h.key])).join(","),
  );
  // RFC4180 recommends CRLF line breaks
  return [headerLine, ...lines].join("\r\n") + "\r\n";
}

