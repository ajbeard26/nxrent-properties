import "server-only";

import { prisma } from "@/lib/prisma";
import { balanceFromLedgerEntries } from "@/lib/properties-ledger-math";

export { balanceFromLedgerEntries } from "@/lib/properties-ledger-math";

export async function getPropertyLeaseBalanceCents(opts: {
  ownerId: string;
  leaseId: string;
}): Promise<number> {
  const entries = await prisma.propertyLedgerEntry.findMany({
    where: { ownerId: opts.ownerId, leaseId: opts.leaseId },
    select: { type: true, amountCents: true },
    orderBy: { occurredAt: "asc" },
  });
  return balanceFromLedgerEntries(entries);
}
