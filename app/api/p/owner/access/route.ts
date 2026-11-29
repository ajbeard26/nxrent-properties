import { NextResponse } from "next/server";
import { getOwnerAccessContext } from "@/lib/owner-permissions";
import { getPropertiesModuleEnabled } from "@/lib/properties-access";
import { getSessionUserLite } from "@/lib/session";

/**
 * Properties host gate: logged-in owner/staff may use p.nxrent.com only when
 * platform admin has enabled Properties for their workspace.
 */
export async function GET() {
  const user = await getSessionUserLite();
  if (!user) {
    return NextResponse.json({ ok: false, code: "UNAUTHENTICATED" }, { status: 401 });
  }

  if (user.role === "ADMIN") {
    return NextResponse.json({
      ok: false,
      code: "ADMIN_USE_MAIN_APP",
      error: "Platform admins use the main NXRENT app, not the Properties portal.",
    });
  }

  const ctx = await getOwnerAccessContext(user);
  if (!ctx) {
    return NextResponse.json({
      ok: false,
      code: "NOT_OWNER",
      error: "Sign in with a property manager account.",
    });
  }

  const enabled = await getPropertiesModuleEnabled(ctx.ownerId);
  if (!enabled) {
    return NextResponse.json(
      {
        ok: false,
        code: "PROPERTIES_MODULE_DISABLED",
        error:
          "Properties is not turned on for this workspace. Ask NXRENT to enable it before signing in here.",
        ownerId: ctx.ownerId,
      },
      { status: 403 },
    );
  }

  return NextResponse.json({
    ok: true,
    ownerId: ctx.ownerId,
    propertiesModuleEnabled: true,
  });
}
