import { safeInternalNextPath } from "@/lib/safe-internal-path";

export type LoginRole = "ADMIN" | "OWNER" | "TENANT";

function isPathWithin(path: string, section: string): boolean {
  return path === section || path.startsWith(`${section}/`) || path.startsWith(`${section}?`);
}

function defaultLoginDestination(role?: LoginRole): string {
  if (role === "ADMIN") return "/admin";
  if (role === "TENANT") return "/portal";
  return "/dashboard";
}

export function resolveLoginDestination(input: {
  requestedPath?: string | null;
  roleRedirect?: string | null;
  role?: LoginRole;
}): string {
  const fallback =
    safeInternalNextPath(input.roleRedirect ?? null) ?? defaultLoginDestination(input.role);
  const requested = safeInternalNextPath(input.requestedPath ?? null);
  if (!requested) return fallback;

  if (input.role === "TENANT") {
    return isPathWithin(requested, "/portal") ? requested : fallback;
  }
  if (input.role === "ADMIN") {
    return isPathWithin(requested, "/admin") ? requested : fallback;
  }
  if (input.role === "OWNER") {
    return isPathWithin(requested, "/portal") || isPathWithin(requested, "/admin")
      ? fallback
      : requested;
  }
  return fallback;
}
