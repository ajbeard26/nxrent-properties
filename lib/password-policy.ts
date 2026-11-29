/** Shared minimum length for owner registration and tenant portal passwords. */
export const MIN_PASSWORD_LENGTH = 8;

export function passwordPolicyError(password: unknown): string | null {
  const s = typeof password === "string" ? password : String(password ?? "");
  if (s.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  return null;
}
