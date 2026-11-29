/**
 * Validates the `ticket` query param before using it in the UI.
 * Rejects path injection, oversized values, and non–ticket-id shapes.
 *
 * Ownership is **not** implied by a passing value — callers must only select
 * an id that appears in an owner-scoped API response (e.g. `/api/billing` tickets).
 */
export function sanitizeSupportTicketIdParam(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s || s.length > 36) return null;
  // Prisma `cuid()` ids: start with letter, lowercase alphanum, typically 25 chars
  if (!/^[a-z][a-z0-9]{7,34}$/.test(s)) return null;
  return s;
}
