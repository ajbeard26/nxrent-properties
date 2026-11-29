import type { UserRole } from "@/generated/prisma/client";
import { getOwnerAccessContext } from "@/lib/owner-permissions";
import { prisma } from "@/lib/prisma";

type OwnerWorkspaceBrowserUser = {
  id: string;
  role: UserRole | string;
  salonOwner?: { id: string } | null;
};

/** Salon owner workspace pages (dashboard, settings, etc.) — not marketplace admin. */
export async function canAccessOwnerWorkspaceBrowser(
  user: OwnerWorkspaceBrowserUser | null | undefined,
): Promise<boolean> {
  if (!user) return false;
  if (user.role === "OWNER") return true;
  if (user.role !== "TENANT") return false;

  const ctx = await getOwnerAccessContext({
    id: user.id,
    role: user.role,
    salonOwner: user.salonOwner ?? null,
  });
  if (ctx) return true;

  if (user.salonOwner?.id) return true;

  return false;
}

/** Edge/proxy check when only userId + role are available from the session token. */
export async function tenantCanAccessOwnerWorkspaceBrowser(userId: string): Promise<boolean> {
  const [membership, salonOwner] = await Promise.all([
    prisma.ownerTeamMember.findFirst({ where: { userId }, select: { id: true } }),
    prisma.salonOwner.findUnique({ where: { userId }, select: { id: true } }),
  ]);
  return Boolean(membership || salonOwner);
}
