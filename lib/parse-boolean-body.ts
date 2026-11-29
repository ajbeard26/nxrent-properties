/**
 * Parse JSON/body boolean flags without treating the string "false" as true.
 */
export function parseStrictBooleanBody(value: unknown): boolean {
  if (value === true || value === 1) return true;
  if (value === false || value === 0 || value == null || value === "") return false;
  if (typeof value === "string") {
    const s = value.trim().toLowerCase();
    return s === "true" || s === "1" || s === "yes";
  }
  return false;
}
