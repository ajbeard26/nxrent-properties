import "server-only";

import { NextResponse } from "next/server";
import type { OwnerAccessContext } from "@/lib/owner-permissions";
import type { OwnerPermissionKey } from "@/lib/owner-permission-options";
import { prisma } from "@/lib/prisma";

/** Load the platform-admin Properties toggle for a workspace. */
export async function getPropertiesModuleEnabled(ownerId: string): Promise<boolean> {
  const row = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: { propertiesModuleEnabled: true },
  });
  return Boolean(row?.propertiesModuleEnabled);
}

export function propertiesModuleDisabledResponse() {
  return NextResponse.json(
    { error: "Properties is not enabled for this workspace.", code: "PROPERTIES_MODULE_DISABLED" },
    { status: 404 },
  );
}

export function propertiesPermissionDeniedResponse() {
  return NextResponse.json(
    { error: "You do not have permission to access Properties.", code: "OWNER_PERMISSION_DENIED" },
    { status: 403 },
  );
}

function hasPropertiesPermission(
  permissions: ReadonlySet<string>,
  permission: OwnerPermissionKey,
): boolean {
  if (permissions.has(permission)) return true;
  if (permission === "properties.read" && permissions.has("properties.write")) return true;
  return false;
}

/**
 * Gate owner/staff Properties APIs and pages.
 * Checks the platform-admin feature flag and workspace role permissions.
 */
export async function requirePropertiesModule(
  ctx: OwnerAccessContext,
  permission: "properties.read" | "properties.write" | "properties.settings",
): Promise<{ ok: true } | { error: NextResponse }> {
  const enabled = await getPropertiesModuleEnabled(ctx.ownerId);
  if (!enabled) {
    return { error: propertiesModuleDisabledResponse() };
  }
  if (!hasPropertiesPermission(ctx.permissions, permission)) {
    return { error: propertiesPermissionDeniedResponse() };
  }
  return { ok: true };
}

/** Pause queued notice emails when Properties is disabled for a workspace. */
export async function pauseQueuedPropertyNoticeEmails(ownerId: string): Promise<number> {
  const result = await prisma.propertyNoticeEmail.updateMany({
    where: { ownerId, status: "QUEUED" },
    data: { status: "PAUSED", pausedAt: new Date() },
  });
  return result.count;
}
