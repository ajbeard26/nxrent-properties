export class InputValidationError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "InputValidationError";
    this.status = status;
  }
}

type StringOptions = {
  min?: number;
  max?: number;
  allowEmpty?: boolean;
};

export async function readJsonObject(req: Request): Promise<Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = await req.json();
  } catch {
    throw new InputValidationError("Invalid JSON body");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new InputValidationError("Request body must be a JSON object");
  }
  return parsed as Record<string, unknown>;
}

export function asTrimmedString(
  value: unknown,
  field: string,
  opts: StringOptions = {},
): string {
  const raw = typeof value === "string" ? value : value == null ? "" : String(value);
  const trimmed = raw.trim();
  const min = opts.min ?? 0;
  const max = opts.max ?? 0;
  if (!opts.allowEmpty && trimmed.length === 0) {
    throw new InputValidationError(`${field} is required`);
  }
  if (trimmed.length < min) {
    throw new InputValidationError(`${field} must be at least ${min} characters`);
  }
  if (max > 0 && trimmed.length > max) {
    throw new InputValidationError(`${field} must be at most ${max} characters`);
  }
  return trimmed;
}

export function asOptionalTrimmedString(
  value: unknown,
  opts: { max?: number } = {},
): string | null {
  if (value == null || value === "") return null;
  const s = String(value).trim();
  if (!s) return null;
  if (opts.max && s.length > opts.max) return s.slice(0, opts.max);
  return s;
}

export function asBoolean(value: unknown, defaultValue = false): boolean {
  if (value == null) return defaultValue;
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const v = value.trim().toLowerCase();
    if (v === "true" || v === "1") return true;
    if (v === "false" || v === "0") return false;
  }
  return Boolean(value);
}

export function asEnum<T extends readonly string[]>(
  value: unknown,
  field: string,
  allowed: T,
  fallback?: T[number],
): T[number] {
  const raw = typeof value === "string" ? value.trim().toUpperCase() : "";
  const hit = allowed.find((item) => item === raw);
  if (hit) return hit;
  if (fallback) return fallback;
  throw new InputValidationError(`${field} is invalid`);
}

