import "server-only";
import { prisma } from "@/lib/prisma";
import { getAmbassadorProgramConfig } from "@/lib/ambassador/config";
import { commissionAvailableAt, commissionFingerprint } from "@/lib/ambassador/access";

export { commissionFingerprint } from "@/lib/ambassador/access";

/** Post an earned commission (pending until hold elapses). Idempotent by fingerprint. */
export async function postAmbassadorCommission(input: {
  profileId: string;
  referralId: string;
  amountCents: number;
  sourceInvoiceId: string;
  sourcePeriodStart?: Date | null;
  sourcePeriodEnd?: Date | null;
  rateBps?: number;
  note?: string;
}): Promise<{ created: boolean; id: string | null }> {
  if (input.amountCents <= 0) return { created: false, id: null };
  const config = await getAmbassadorProgramConfig();
  const rateBps = input.rateBps ?? config.commissionRateBps;
  const availableAt = commissionAvailableAt(new Date(), config.commissionHoldDays);
  const fingerprint = commissionFingerprint([
    "earned",
    input.profileId,
    input.referralId,
    input.sourceInvoiceId,
  ]);

  try {
    const row = await prisma.ambassadorCommissionLedger.create({
      data: {
        profileId: input.profileId,
        referralId: input.referralId,
        kind: "EARNED",
        status: "PENDING",
        amountCents: input.amountCents,
        commissionRateBps: rateBps,
        sourceInvoiceId: input.sourceInvoiceId.slice(0, 64),
        sourcePeriodStart: input.sourcePeriodStart ?? null,
        sourcePeriodEnd: input.sourcePeriodEnd ?? null,
        availableAt,
        note: input.note?.slice(0, 500) || null,
        fingerprint,
      },
      select: { id: true },
    });
    return { created: true, id: row.id };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("Unique") || msg.includes("fingerprint")) {
      const existing = await prisma.ambassadorCommissionLedger.findUnique({
        where: { fingerprint },
        select: { id: true },
      });
      return { created: false, id: existing?.id ?? null };
    }
    throw err;
  }
}

/** Promote PENDING rows whose availableAt has passed. */
export async function promoteHeldCommissions(now = new Date()): Promise<number> {
  const result = await prisma.ambassadorCommissionLedger.updateMany({
    where: {
      status: "PENDING",
      availableAt: { lte: now },
      amountCents: { gt: 0 },
    },
    data: {
      status: "AVAILABLE",
      kind: "AVAILABLE",
    },
  });
  return result.count;
}

/** Attach available ledger rows to a payout and mark PAID (compensating entry style). */
export async function markLedgerPaidForPayout(profileId: string, payoutId: string, amountCents: number) {
  const rows = await prisma.ambassadorCommissionLedger.findMany({
    where: { profileId, status: "AVAILABLE", payoutId: null, amountCents: { gt: 0 } },
    orderBy: { createdAt: "asc" },
  });
  let remaining = amountCents;
  for (const row of rows) {
    if (remaining <= 0) break;
    if (row.amountCents > remaining) continue;
    await prisma.ambassadorCommissionLedger.update({
      where: { id: row.id },
      data: { status: "PAID", kind: "PAID", payoutId, paidAt: new Date() },
    });
    remaining -= row.amountCents;
  }
}

/** Reverse paid commissions back to available (admin correction). */
export async function reversePayoutLedger(payoutId: string, note: string) {
  const paid = await prisma.ambassadorCommissionLedger.findMany({
    where: { payoutId, status: "PAID" },
  });
  for (const row of paid) {
    await prisma.ambassadorCommissionLedger.update({
      where: { id: row.id },
      data: { status: "AVAILABLE", kind: "AVAILABLE", payoutId: null, paidAt: null, note: note.slice(0, 500) },
    });
  }
}
