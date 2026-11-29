import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";

/** URL-safe opaque token for `/join-waitlist/[token]`. */
export function newWaitlistPublicToken(): string {
  return randomBytes(24).toString("base64url");
}

/** Ensures the owner has a stable public waitlist token (first load of Waitlist manager). */
export async function ensureOwnerWaitlistPublicToken(ownerId: string): Promise<string> {
  return prisma.$transaction(async (tx) => {
    const row = await tx.salonOwner.findUnique({
      where: { id: ownerId },
      select: { waitlistPublicToken: true },
    });
    if (row?.waitlistPublicToken) return row.waitlistPublicToken;
    for (let attempt = 0; attempt < 8; attempt++) {
      const token = newWaitlistPublicToken();
      try {
        await tx.salonOwner.update({
          where: { id: ownerId },
          data: { waitlistPublicToken: token },
        });
        return token;
      } catch {
        const again = await tx.salonOwner.findUnique({
          where: { id: ownerId },
          select: { waitlistPublicToken: true },
        });
        if (again?.waitlistPublicToken) return again.waitlistPublicToken;
      }
    }
    throw new Error("waitlistPublicToken");
  });
}
