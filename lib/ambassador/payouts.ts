import "server-only";
import crypto from "node:crypto";
import type { AmbassadorPayoutMethodType, AmbassadorPayoutStatus } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAmbassadorProgramConfig, nextAmbassadorPayoutDate } from "@/lib/ambassador/config";
import { getAmbassadorBalances } from "@/lib/ambassador/balances";
import { markLedgerPaidForPayout, reversePayoutLedger } from "@/lib/ambassador/ledger";
import { canTransitionAmbassadorPayout } from "@/lib/ambassador/payout-transitions";
import { ambassadorTaxAllowsPayout } from "@/lib/ambassador/tax";
import { meetsAmbassadorMinimumPayout } from "@/lib/ambassador/access";
import { recordAmbassadorAudit } from "@/lib/ambassador/audit";

async function appendPayoutEvent(
  payoutId: string,
  fromStatus: AmbassadorPayoutStatus | null,
  toStatus: AmbassadorPayoutStatus,
  actorEmail: string | null,
  note?: string,
) {
  await prisma.ambassadorPayoutEvent.create({
    data: {
      payoutId,
      fromStatus: fromStatus ?? undefined,
      toStatus,
      actorEmail: actorEmail?.slice(0, 320) || null,
      note: note?.slice(0, 500) || null,
    },
  });
}

export async function transitionAmbassadorPayout(input: {
  payoutId: string;
  toStatus: AmbassadorPayoutStatus;
  actorEmail: string;
  note?: string;
}) {
  const payout = await prisma.ambassadorPayout.findUnique({ where: { id: input.payoutId } });
  if (!payout) throw new Error("Payout not found");
  if (!canTransitionAmbassadorPayout(payout.status, input.toStatus)) {
    throw new Error(`Cannot move payout from ${payout.status} to ${input.toStatus}`);
  }
  const updated = await prisma.ambassadorPayout.update({
    where: { id: payout.id },
    data: {
      status: input.toStatus,
      ...(input.toStatus === "APPROVED"
        ? { approvedAt: new Date(), approvedByEmail: input.actorEmail.slice(0, 320) }
        : {}),
      ...(input.toStatus === "PAID" ? { paidAt: new Date() } : {}),
      ...(input.toStatus === "FAILED" || input.toStatus === "CANCELLED"
        ? { failedReason: input.note?.slice(0, 500) || null }
        : {}),
    },
  });
  await appendPayoutEvent(payout.id, payout.status, input.toStatus, input.actorEmail, input.note);
  return updated;
}

/** Create ELIGIBLE/AWAITING_APPROVAL payouts for ambassadors at/above minimum. */
export async function generateEligibleAmbassadorPayouts(actorEmail = "system@cron"): Promise<number> {
  const config = await getAmbassadorProgramConfig();
  const estimated = nextAmbassadorPayoutDate(new Date(), config.payoutProcessingDay);
  const profiles = await prisma.ambassadorProfile.findMany({
    where: { status: { in: ["APPROVED", "ACTIVE"] }, preferredPayoutMethod: { not: null } },
    select: {
      id: true,
      preferredPayoutMethod: true,
      payoutSecurityHoldUntil: true,
      achMethod: { select: { id: true } },
      checkMethod: { select: { id: true } },
      taxProfile: { select: { w9Status: true } },
    },
  });

  let created = 0;
  for (const profile of profiles) {
    if (profile.payoutSecurityHoldUntil && profile.payoutSecurityHoldUntil > new Date()) continue;
    const method = profile.preferredPayoutMethod;
    if (!method) continue;
    if (method === "ACH" && !profile.achMethod) continue;
    if (method === "CHECK" && !profile.checkMethod) continue;
    if (!(await ambassadorTaxAllowsPayout(profile.id, config))) continue;

    const balances = await getAmbassadorBalances(profile.id);
    if (!meetsAmbassadorMinimumPayout(balances.availableCents, config.minimumPayoutCents)) continue;

    const open = await prisma.ambassadorPayout.count({
      where: {
        profileId: profile.id,
        status: {
          in: [
            "PENDING_ELIGIBILITY",
            "ELIGIBLE",
            "AWAITING_APPROVAL",
            "APPROVED",
            "PROCESSING",
            "ACH_INITIATED",
            "CHECK_ISSUED",
            "CHECK_MAILED",
          ],
        },
      },
    });
    if (open > 0) continue;

    const feeCents = method === "ACH" ? config.achFeeCents : config.checkFeeCents;
    const grossCents = balances.availableCents;
    const netCents = Math.max(0, grossCents - feeCents);
    const monthKey = new Date().toISOString().slice(0, 7);
    const idempotencyKey = `eligible:${profile.id}:${monthKey}:${method}`;

    try {
      const payout = await prisma.ambassadorPayout.create({
        data: {
          profileId: profile.id,
          method,
          status: "AWAITING_APPROVAL",
          grossCents,
          feeCents,
          netCents,
          idempotencyKey,
          estimatedProcessAt: estimated,
        },
      });
      await appendPayoutEvent(payout.id, null, "AWAITING_APPROVAL", actorEmail, "Monthly eligibility");
      created += 1;
    } catch {
      // duplicate idempotency — skip
    }
  }
  return created;
}

export async function approveAmbassadorPayout(payoutId: string, actorEmail: string) {
  const payout = await transitionAmbassadorPayout({
    payoutId,
    toStatus: "APPROVED",
    actorEmail,
    note: "Approved",
  });
  await recordAmbassadorAudit({
    profileId: payout.profileId,
    actorEmail,
    action: "payout.approved",
    meta: { payoutId },
  });
  return payout;
}

export async function initiateAmbassadorAch(input: {
  payoutId: string;
  actorEmail: string;
  transactionRef?: string;
  documentationPath?: string;
}) {
  const payout = await prisma.ambassadorPayout.findUnique({ where: { id: input.payoutId } });
  if (!payout) throw new Error("Payout not found");
  if (payout.method !== "ACH") throw new Error("Payout is not ACH");

  let current = payout;
  if (current.status === "APPROVED") {
    current = await transitionAmbassadorPayout({
      payoutId: current.id,
      toStatus: "PROCESSING",
      actorEmail: input.actorEmail,
    });
  }
  current = await transitionAmbassadorPayout({
    payoutId: current.id,
    toStatus: "ACH_INITIATED",
    actorEmail: input.actorEmail,
    note: input.transactionRef ? `Ref ${input.transactionRef}` : "ACH initiated",
  });

  await prisma.ambassadorAchTransfer.upsert({
    where: { payoutId: current.id },
    create: {
      payoutId: current.id,
      transactionRef: input.transactionRef?.slice(0, 120) || null,
      initiatedAt: new Date(),
      documentationPath: input.documentationPath?.slice(0, 500) || null,
      recordedByEmail: input.actorEmail.slice(0, 320),
    },
    update: {
      transactionRef: input.transactionRef?.slice(0, 120) || null,
      initiatedAt: new Date(),
      documentationPath: input.documentationPath?.slice(0, 500) || null,
      recordedByEmail: input.actorEmail.slice(0, 320),
    },
  });

  await recordAmbassadorAudit({
    profileId: current.profileId,
    actorEmail: input.actorEmail,
    action: "payout.ach_initiated",
    meta: { payoutId: current.id, transactionRef: input.transactionRef || null },
  });
  return current;
}

/** Confirm ACH only after bank confirmation — marks Paid and attaches ledger. */
export async function confirmAmbassadorAchPaid(input: {
  payoutId: string;
  actorEmail: string;
  transactionRef?: string;
}) {
  const payout = await prisma.ambassadorPayout.findUnique({ where: { id: input.payoutId } });
  if (!payout) throw new Error("Payout not found");
  if (payout.status !== "ACH_INITIATED") throw new Error("ACH must be initiated before confirmation");

  await prisma.ambassadorAchTransfer.upsert({
    where: { payoutId: payout.id },
    create: {
      payoutId: payout.id,
      transactionRef: input.transactionRef?.slice(0, 120) || null,
      initiatedAt: new Date(),
      confirmedAt: new Date(),
      recordedByEmail: input.actorEmail.slice(0, 320),
    },
    update: {
      confirmedAt: new Date(),
      transactionRef: input.transactionRef?.slice(0, 120) || undefined,
      recordedByEmail: input.actorEmail.slice(0, 320),
    },
  });

  await markLedgerPaidForPayout(payout.profileId, payout.id, payout.grossCents);
  const paid = await transitionAmbassadorPayout({
    payoutId: payout.id,
    toStatus: "PAID",
    actorEmail: input.actorEmail,
    note: "ACH confirmed",
  });
  await recordAmbassadorAudit({
    profileId: payout.profileId,
    actorEmail: input.actorEmail,
    action: "payout.ach_confirmed",
    meta: { payoutId: payout.id },
  });
  return paid;
}

export async function issueAmbassadorCheck(input: {
  payoutId: string;
  actorEmail: string;
  checkNumber: string;
  trackingNumber?: string;
}) {
  const checkNumber = input.checkNumber.trim();
  if (!checkNumber) throw new Error("Check number required");

  const existing = await prisma.ambassadorCheckPayment.findUnique({ where: { checkNumber } });
  if (existing && existing.payoutId !== input.payoutId) {
    throw new Error("Check number already used");
  }

  const payout = await prisma.ambassadorPayout.findUnique({
    where: { id: input.payoutId },
    include: { profile: { include: { checkMethod: true } } },
  });
  if (!payout) throw new Error("Payout not found");
  if (payout.method !== "CHECK") throw new Error("Payout is not paper check");
  const method = payout.profile.checkMethod;
  if (!method) throw new Error("Ambassador has no check mailing address");

  if (payout.status === "APPROVED") {
    await transitionAmbassadorPayout({
      payoutId: payout.id,
      toStatus: "PROCESSING",
      actorEmail: input.actorEmail,
    });
  }
  const issued = await transitionAmbassadorPayout({
    payoutId: payout.id,
    toStatus: "CHECK_ISSUED",
    actorEmail: input.actorEmail,
    note: `Check ${checkNumber}`,
  });

  const payee = method.businessName
    ? `${method.legalPayeeName} dba ${method.businessName}`
    : method.legalPayeeName;
  const address = [
    method.addressLine1,
    method.addressLine2,
    `${method.city}, ${method.state} ${method.postalCode}`,
    method.country,
  ]
    .filter(Boolean)
    .join("\n");

  await prisma.ambassadorCheckPayment.upsert({
    where: { payoutId: issued.id },
    create: {
      payoutId: issued.id,
      checkNumber,
      payeeSnapshot: payee.slice(0, 200),
      addressSnapshot: address,
      issuedAt: new Date(),
      trackingNumber: input.trackingNumber?.slice(0, 80) || null,
      recordedByEmail: input.actorEmail.slice(0, 320),
    },
    update: {
      checkNumber,
      issuedAt: new Date(),
      trackingNumber: input.trackingNumber?.slice(0, 80) || null,
      recordedByEmail: input.actorEmail.slice(0, 320),
    },
  });

  await recordAmbassadorAudit({
    profileId: issued.profileId,
    actorEmail: input.actorEmail,
    action: "payout.check_issued",
    meta: { payoutId: issued.id, checkNumber },
  });
  return issued;
}

export async function mailAmbassadorCheck(input: {
  payoutId: string;
  actorEmail: string;
  trackingNumber?: string;
}) {
  const payout = await transitionAmbassadorPayout({
    payoutId: input.payoutId,
    toStatus: "CHECK_MAILED",
    actorEmail: input.actorEmail,
  });
  await prisma.ambassadorCheckPayment.update({
    where: { payoutId: payout.id },
    data: {
      mailedAt: new Date(),
      trackingNumber: input.trackingNumber?.slice(0, 80) || undefined,
      recordedByEmail: input.actorEmail.slice(0, 320),
    },
  });
  return payout;
}

export async function clearAmbassadorCheck(input: { payoutId: string; actorEmail: string }) {
  const payout = await prisma.ambassadorPayout.findUnique({ where: { id: input.payoutId } });
  if (!payout) throw new Error("Payout not found");
  if (payout.status !== "CHECK_MAILED" && payout.status !== "CHECK_ISSUED") {
    throw new Error("Check must be issued/mailed before clearing");
  }
  if (payout.status === "CHECK_ISSUED") {
    await transitionAmbassadorPayout({
      payoutId: payout.id,
      toStatus: "CHECK_MAILED",
      actorEmail: input.actorEmail,
      note: "Assumed mailed on clear",
    });
  }
  await prisma.ambassadorCheckPayment.update({
    where: { payoutId: payout.id },
    data: { clearedAt: new Date(), recordedByEmail: input.actorEmail.slice(0, 320) },
  });
  await markLedgerPaidForPayout(payout.profileId, payout.id, payout.grossCents);
  return transitionAmbassadorPayout({
    payoutId: payout.id,
    toStatus: "PAID",
    actorEmail: input.actorEmail,
    note: "Check cleared",
  });
}

export async function voidAmbassadorCheck(input: { payoutId: string; actorEmail: string; note?: string }) {
  const payout = await transitionAmbassadorPayout({
    payoutId: input.payoutId,
    toStatus: "VOIDED",
    actorEmail: input.actorEmail,
    note: input.note || "Voided",
  });
  await prisma.ambassadorCheckPayment.update({
    where: { payoutId: payout.id },
    data: { voidedAt: new Date(), recordedByEmail: input.actorEmail.slice(0, 320) },
  });
  return payout;
}

export async function reverseAmbassadorPayout(input: {
  payoutId: string;
  actorEmail: string;
  note: string;
}) {
  const payout = await prisma.ambassadorPayout.findUnique({ where: { id: input.payoutId } });
  if (!payout) throw new Error("Payout not found");
  if (payout.status !== "PAID") throw new Error("Only paid payouts can be reversed");
  await reversePayoutLedger(payout.id, input.note);
  const updated = await prisma.ambassadorPayout.update({
    where: { id: payout.id },
    data: {
      status: "CANCELLED",
      failedReason: input.note.slice(0, 500),
      reconcileNote: input.note,
    },
  });
  await appendPayoutEvent(payout.id, "PAID", "CANCELLED", input.actorEmail, input.note);
  await recordAmbassadorAudit({
    profileId: payout.profileId,
    actorEmail: input.actorEmail,
    action: "payout.reversed",
    meta: { payoutId: payout.id },
  });
  return updated;
}

export function newPayoutIdempotencyKey(prefix: string): string {
  return `${prefix}:${crypto.randomBytes(8).toString("hex")}`;
}

export type { AmbassadorPayoutMethodType };
