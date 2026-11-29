import "server-only";

import { prisma } from "@/lib/prisma";
import { DEMO_EMAIL_DOMAIN } from "@/lib/demo-sandbox";
import { SIGNUP_STATUS_PENDING_EMAIL } from "@/lib/signup-status";

/** Active salon partners counting toward the Road to 50 marketing milestone. */
export async function countRoadTo50SalonPartners(): Promise<number> {
  try {
    return await prisma.salonOwner.count({
      where: {
        NOT: [
          { email: { endsWith: DEMO_EMAIL_DOMAIN } },
          { AND: [{ isGuidedSandbox: true }, { sandboxConvertedAt: null }] },
        ],
        user: {
          is: {
            isActive: true,
            signupStatus: { not: SIGNUP_STATUS_PENDING_EMAIL },
            OR: [
              { ownerEmailVerifiedAt: { not: null } },
              { googleSub: { not: null } },
            ],
          },
        },
      },
    });
  } catch {
    return 0;
  }
}
