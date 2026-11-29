import "server-only";

import { NextResponse } from "next/server";
import type { OwnerPermissionKey } from "@/lib/owner-permission-options";
import { gateAndRequireOwnerCtx } from "@/lib/owner-workspace-api";
import type { OwnerAccessContext, OwnerSessionUser } from "@/lib/owner-permissions";
import { requirePropertiesModule } from "@/lib/properties-access";
import { getSessionUserLite } from "@/lib/session";

/**
 * Session + workspace standing + Properties feature flag + permission.
 * Use at the top of every owner Properties API handler.
 */
export async function gatePropertiesOwnerApi(
  req: Request,
  permission: Extract<OwnerPermissionKey, "properties.read" | "properties.write" | "properties.settings">,
): Promise<{ ctx: OwnerAccessContext; user: OwnerSessionUser } | { error: NextResponse }> {
  const user = await getSessionUserLite();
  const result = await gateAndRequireOwnerCtx(req, user, permission);
  if ("error" in result) return result;
  const moduleGate = await requirePropertiesModule(result.ctx, permission);
  if ("error" in moduleGate) return moduleGate;
  return { ctx: result.ctx, user: user as OwnerSessionUser };
}

export function noStoreJson(data: unknown, init?: { status?: number }) {
  return NextResponse.json(data, {
    status: init?.status ?? 200,
    headers: {
      "Cache-Control": "no-store, private",
      Pragma: "no-cache",
    },
  });
}
