import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { gateOwnerOrTeamWorkspace } from "@/lib/owner-workspace-gate";
import { InputValidationError, asOptionalTrimmedString, readJsonObject } from "@/lib/api-input";
import { requireOwnerCtx } from "@/lib/owner-permissions";
import { canUseOwnerLocationMapView } from "@/lib/plans";
import { getSessionUserLite } from "@/lib/session";

function mapSaveError(e: unknown): { status: number; error: string } {
  const raw = e instanceof Error ? e.message : String(e);
  if (e instanceof Prisma.PrismaClientValidationError) {
    return {
      status: 503,
      error:
        "Map default could not be saved. Run `npx prisma migrate deploy` and `npx prisma generate`, then restart the dev server.",
    };
  }
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === "P2022" || raw.includes("Unknown column") || raw.includes("does not exist")) {
      return {
        status: 503,
        error:
          "Database is not migrated for default map locations. Run: npx prisma migrate deploy",
      };
    }
  }
  return { status: 500, error: "Failed to update" };
}

export async function PATCH(req: Request) {
  try {
    const user = await getSessionUserLite();
    const access = await requireOwnerCtx(user, "settings.write");
    if ("error" in access) return access.error;
    const { ctx } = access;

    if (!canUseOwnerLocationMapView(ctx.plan)) {
      return NextResponse.json(
        { success: false, error: "Location map defaults require Growth or Scale." },
        { status: 403 },
      );
    }

    const ws = await gateOwnerOrTeamWorkspace(req, user!);
    if (ws) return ws;

    const body = await readJsonObject(req);
    const locationId = asOptionalTrimmedString(body.locationId);
    if (!locationId) {
      await prisma.salonOwner.update({
        where: { id: ctx.ownerId },
        data: { defaultMapLocationId: null },
      });
      return NextResponse.json({ success: true, defaultMapLocationId: null });
    }
    const locationRow = await prisma.location.findFirst({
      where: { id: locationId, ownerId: ctx.ownerId },
      select: { id: true },
    });
    if (!locationRow) {
      return NextResponse.json({ success: false, error: "Location not found" }, { status: 400 });
    }

    await prisma.salonOwner.update({
      where: { id: ctx.ownerId },
      data: { defaultMapLocationId: locationId },
    });

    return NextResponse.json({ success: true, defaultMapLocationId: locationId });
  } catch (e) {
    if (e instanceof InputValidationError) {
      return NextResponse.json({ success: false, error: e.message }, { status: e.status });
    }
    console.error(e);
    const { status, error } = mapSaveError(e);
    return NextResponse.json({ success: false, error }, { status });
  }
}
