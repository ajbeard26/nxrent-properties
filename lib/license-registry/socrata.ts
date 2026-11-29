import { normalizeLicenseNumber } from "@/lib/license-registry/types";

function socrataHeaders(): HeadersInit {
  const headers: Record<string, string> = { Accept: "application/json" };
  const token = (process.env.SOCRATA_APP_TOKEN || "").trim();
  if (token) headers["X-App-Token"] = token;
  return headers;
}

export async function fetchSocrataJson<T extends Record<string, unknown>>(
  baseUrl: string,
  params: Record<string, string>,
): Promise<T[]> {
  const url = new URL(baseUrl);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  const response = await fetch(url.toString(), {
    method: "GET",
    headers: socrataHeaders(),
    signal: AbortSignal.timeout(12_000),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`License registry request failed (${response.status})`);
  }
  const body = (await response.json()) as unknown;
  if (!Array.isArray(body)) {
    throw new Error("License registry returned an unexpected response");
  }
  return body as T[];
}

/** Escape a string for use inside a SoQL single-quoted literal. */
export function soqlQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export function soqlLicenseEquals(field: string, licenseNumber: string): string {
  const normalized = normalizeLicenseNumber(licenseNumber);
  const raw = licenseNumber.trim();
  const clauses = [`upper(${field}) = ${soqlQuote(normalized)}`];
  if (raw && raw !== normalized) {
    clauses.push(`${field} = ${soqlQuote(raw)}`);
  }
  return clauses.length === 1 ? clauses[0] : `(${clauses.join(" OR ")})`;
}
