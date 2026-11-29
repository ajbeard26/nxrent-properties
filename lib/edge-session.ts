import { jwtVerify } from "jose";
import type { UserRole } from "@/generated/prisma/client";
import { ownerPrimaryNeedsEmailVerification } from "@/lib/owner-email-verification";
import { tenantCanAccessOwnerWorkspaceBrowser } from "@/lib/owner-workspace-browser-access";
import { prisma } from "@/lib/prisma";

type EdgeSessionUser = {
  userId: string;
  role: UserRole;
  /** Renter logins with staff or owner workspace access may use owner browser routes. */
  canAccessOwnerWorkspace?: boolean;
  /** Primary owner must verify email before workspace UI. */
  needsEmailVerification?: boolean;
};

/** Edge/proxy session check — signature + DB sessionVersion + active flag + role. */
export async function verifyEdgeSessionToken(token: string): Promise<EdgeSessionUser | null> {
  const rawSecret = process.env.AUTH_SECRET;
  if (!rawSecret) return null;

  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(rawSecret), {
      algorithms: ["HS256"],
    });
    if (typeof payload.userId !== "string" || !payload.userId) return null;

    const sessionVersion =
      typeof payload.sv === "number" && Number.isFinite(payload.sv) ? Math.trunc(payload.sv) : 0;

    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: {
        isActive: true,
        sessionVersion: true,
        role: true,
        ownerEmailVerifiedAt: true,
        salonOwner: { select: { userId: true } },
      },
    });
    if (!user?.isActive || user.sessionVersion !== sessionVersion) return null;

    const canAccessOwnerWorkspace =
      user.role === "OWNER"
        ? true
        : user.role === "TENANT"
          ? await tenantCanAccessOwnerWorkspaceBrowser(payload.userId)
          : false;

    const needsEmailVerification = await ownerPrimaryNeedsEmailVerification({
      id: payload.userId,
      role: user.role,
      ownerEmailVerifiedAt: user.ownerEmailVerifiedAt,
      salonOwner: user.salonOwner,
    });

    return {
      userId: payload.userId,
      role: user.role,
      canAccessOwnerWorkspace,
      needsEmailVerification,
    };
  } catch {
    return null;
  }
}
