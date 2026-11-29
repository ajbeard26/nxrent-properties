import "server-only";

import { prisma } from "@/lib/prisma";

export async function ensureInviteCode(ownerId: string) {
  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: { inviteCode: true },
  });

  if (owner?.inviteCode) {
    return owner.inviteCode;
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = `NX${crypto.randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`;

    const existing = await prisma.salonOwner.findUnique({
      where: { inviteCode: candidate },
      select: { id: true },
    });

    if (existing) continue;

    await prisma.salonOwner.update({
      where: { id: ownerId },
      data: { inviteCode: candidate },
    });

    return candidate;
  }

  throw new Error("Unable to generate invite code");
}
