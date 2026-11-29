import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

type Tx = Prisma.TransactionClient;

type MarkFakeAccountInput = {
  userId: string;
  reason: string;
  actorEmail: string;
  /** When true (default), also set workspace standing to SUSPENDED for owners. */
  suspendWorkspace?: boolean;
};

/**
 * Flag a login as fake/abuse: disable login, bump sessions, optionally suspend owner workspace.
 */
export async function markUserAsFakeAccount(input: MarkFakeAccountInput) {
  const reason = input.reason.trim().slice(0, 500) || "Marked as fake account";
  const suspendWorkspace = input.suspendWorkspace !== false;
  const now = new Date();

  return prisma.$transaction(async (tx: Tx) => {
    const user = await tx.user.findUnique({
      where: { id: input.userId },
      select: {
        id: true,
        email: true,
        role: true,
        fraudMarkedAt: true,
        salonOwner: { select: { id: true, workspaceStanding: true } },
      },
    });
    if (!user) throw new Error("Account not found");
    if (user.role === "ADMIN") throw new Error("Cannot mark marketplace staff as fake");

    const updated = await tx.user.update({
      where: { id: user.id },
      data: {
        isActive: false,
        sessionVersion: { increment: 1 },
        fraudMarkedAt: now,
        fraudMarkedReason: reason,
        fraudMarkedByEmail: input.actorEmail.slice(0, 320),
      },
      select: {
        id: true,
        email: true,
        isActive: true,
        fraudMarkedAt: true,
        fraudMarkedReason: true,
        fraudMarkedByEmail: true,
        role: true,
      },
    });

    let standing: string | null = null;
    if (suspendWorkspace && user.salonOwner) {
      const owner = await tx.salonOwner.update({
        where: { id: user.salonOwner.id },
        data: {
          workspaceStanding: "SUSPENDED",
          workspaceStandingNote: reason.slice(0, 500),
          workspaceStandingSetAt: now,
        },
        select: { id: true, workspaceStanding: true },
      });
      standing = owner.workspaceStanding;
    }

    return { user: updated, workspaceStanding: standing, ownerId: user.salonOwner?.id ?? null };
  });
}

export async function clearUserFakeAccountFlag(userId: string) {
  return prisma.user.update({
    where: { id: userId },
    data: {
      fraudMarkedAt: null,
      fraudMarkedReason: null,
      fraudMarkedByEmail: null,
    },
    select: {
      id: true,
      email: true,
      isActive: true,
      fraudMarkedAt: true,
      role: true,
      salonOwner: { select: { id: true } },
    },
  });
}
