import { cookies, headers } from "next/headers";

/**
 * Session JWT from cookie (browser) or `Authorization: Bearer <token>` (native app).
 */
export async function getAuthSessionToken(): Promise<string | null> {
  const h = await headers();
  const auth = h.get("authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) {
    const t = auth.slice(7).trim();
    if (t) return t;
  }
  const c = await cookies();
  return c.get("token")?.value ?? null;
}
