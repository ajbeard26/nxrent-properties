import "server-only";
import { prisma } from "@/lib/prisma";

export type AmbassadorBalances = {
  pendingCents: number;
  availableCents: number;
  lifetimeEarnedCents: number;
  lifetimePaidCents: number;
};

export async function getAmbassadorBalances(profileId: string): Promise<AmbassadorBalances> {
  const [pending, available, earned, paid] = await Promise.all([
    prisma.ambassadorCommissionLedger.aggregate({
      where: { profileId, status: "PENDING", amountCents: { gt: 0 } },
      _sum: { amountCents: true },
    }),
    prisma.ambassadorCommissionLedger.aggregate({
      where: { profileId, status: "AVAILABLE", amountCents: { gt: 0 }, payoutId: null },
      _sum: { amountCents: true },
    }),
    prisma.ambassadorCommissionLedger.aggregate({
      where: {
        profileId,
        kind: { in: ["EARNED", "AVAILABLE", "ADJUSTMENT"] },
        amountCents: { gt: 0 },
      },
      _sum: { amountCents: true },
    }),
    prisma.ambassadorCommissionLedger.aggregate({
      where: { profileId, status: "PAID", amountCents: { gt: 0 } },
      _sum: { amountCents: true },
    }),
  ]);

  return {
    pendingCents: pending._sum.amountCents ?? 0,
    availableCents: available._sum.amountCents ?? 0,
    lifetimeEarnedCents: earned._sum.amountCents ?? 0,
    lifetimePaidCents: paid._sum.amountCents ?? 0,
  };
}
