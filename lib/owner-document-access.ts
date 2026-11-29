import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { OwnerAccessContext } from "@/lib/owner-permissions";
import { canAccessOwnerLocation } from "@/lib/owner-permissions";

/** Assigned managers see workspace-wide (null) docs plus their locations. */
export function ownerDocumentWhere(ctx: OwnerAccessContext): Prisma.OwnerDocumentWhereInput {
  if (ctx.locationScope === "ALL") {
    return { ownerId: ctx.ownerId };
  }
  const ids = [...ctx.locationIds];
  return {
    ownerId: ctx.ownerId,
    OR: [{ locationId: null }, ...(ids.length ? [{ locationId: { in: ids } }] : [])],
  };
}

export function canSetOwnerDocumentLocation(
  ctx: OwnerAccessContext,
  locationId: string | null,
): boolean {
  if (locationId == null) {
    // Workspace-wide docs: only ALL-scope managers (or owners).
    return ctx.locationScope === "ALL";
  }
  return canAccessOwnerLocation(ctx, locationId);
}
