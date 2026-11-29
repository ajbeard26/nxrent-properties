import { prisma } from "@/lib/prisma";
import { isDemoEmail } from "@/lib/demo-sandbox";

type PurgeDb = Pick<typeof prisma, "salonOwner" | "user">;

/** Legacy disposable-demo/unverified cleanup only. Financially linked accounts
 * require the permanent closure workflow. Shared authentication identities are
 * preserved, and an unused signup is never recorded as a redeemed promotion. */
export async function purgeSalonOwnerAndUsers(
  ownerId: string,
  db: PurgeDb = prisma,
): Promise<{ userIdsDeleted: number }> {
  if (await prisma.workspaceClosureRecord.findUnique({ where: { activeOwnerId: ownerId }, select: { id: true } })) throw new Error("Retained closure cannot be purged without a separate approved deletion request");
  const owner = await db.salonOwner.findUnique({
    where: { id: ownerId },
    include: {
      user: { select: { id: true, email: true } },
      teamMembers: { select: { userId: true } },
      locations: {
        include: {
          /** All renters on this location (with or without a suite). */
          tenants: { select: { userId: true } },
        },
      },
    },
  });

  if (!owner) {
    return { userIdsDeleted: 0 };
  }
  const disposableDemo = isDemoEmail(owner.email) || owner.isGuidedSandbox && !owner.sandboxConvertedAt;
  if (!disposableDemo && (await prisma.nxrentPlanPayment.count({ where: { ownerId } }) ||
    await prisma.ownerBillingSubscription.count({ where: { ownerId } }) ||
    await prisma.workspaceClosureJob.count({ where: { ownerId } }) ||
    await prisma.invoice.count({ where: { tenant: { location: { ownerId } } } }) ||
    await prisma.payment.count({ where: { tenant: { location: { ownerId } } } }))) {
    throw new Error("Financially linked or permanently closed workspaces must use the reviewed closure/retention workflow; legacy purge is blocked");
  }

  const userIds = new Set<string>();
  if (owner.userId) userIds.add(owner.userId);
  for (const m of owner.teamMembers) {
    userIds.add(m.userId);
  }
  for (const loc of owner.locations) {
    for (const tenant of loc.tenants) {
      if (tenant.userId) userIds.add(tenant.userId);
    }
  }

  await db.salonOwner.delete({ where: { id: ownerId } });

  const del = await db.user.deleteMany({
    where: { id: { in: [...userIds] }, role: { not: "ADMIN" }, salonOwner: { is: null }, tenant: { is: null }, ownerTeamMemberships: { none: {} } },
  });

  return { userIdsDeleted: del.count };
}
