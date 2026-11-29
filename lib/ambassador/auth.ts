import "server-only";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUserLite } from "@/lib/session";
import { isAmbassadorPartnerStatus } from "@/lib/ambassador/access";

export { isAmbassadorPartnerStatus, isOwnAmbassadorResource } from "@/lib/ambassador/access";

export async function getAmbassadorProfileForSession() {
  const user = await getSessionUserLite();
  if (!user) return null;
  const profile = await prisma.ambassadorProfile.findUnique({
    where: { userId: user.id },
    include: {
      application: true,
      achMethod: {
        select: {
          id: true,
          accountKind: true,
          legalHolderName: true,
          bankName: true,
          accountType: true,
          accountLast4: true,
          routingLast4: true,
          authorizationAcceptedAt: true,
          verificationStatus: true,
          verifiedAt: true,
          updatedAt: true,
        },
      },
      checkMethod: true,
      taxProfile: {
        select: {
          registrationType: true,
          legalName: true,
          businessName: true,
          taxIdLast4: true,
          w9Status: true,
          reviewedAt: true,
        },
      },
    },
  });
  if (!profile) return { user, profile: null };
  return { user, profile };
}

/** API guard: approved/active ambassador only. */
export async function requireAmbassadorPartner() {
  const ctx = await getAmbassadorProfileForSession();
  if (!ctx?.user) {
    return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  }
  if (!ctx.profile || !isAmbassadorPartnerStatus(ctx.profile.status)) {
    return NextResponse.json({ error: "Ambassador partner access required" }, { status: 403 });
  }
  return ctx as {
    user: NonNullable<typeof ctx>["user"];
    profile: NonNullable<NonNullable<typeof ctx>["profile"]>;
  };
}
