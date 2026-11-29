import "server-only";

import { prisma } from "@/lib/prisma";
import { sendOwnerPaymentHoldEmail } from "@/lib/email";
import { hasOpenHoldNoticeEpisode } from "@/lib/notification-idempotency";
import { sendOwnerAlertSms, type OwnerSmsAlertRecipient } from "@/lib/sms";

export type HoldNotifyOwner = OwnerSmsAlertRecipient & {
  email?: string | null;
  ownerName?: string | null;
  salonName?: string | null;
};

async function loadHoldNoticeHistory(ownerId: string) {
  const [lastHold, lastRestore] = await Promise.all([
    prisma.emailLog.findFirst({
      where: { ownerId, type: "owner_payment_hold", status: "sent" },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    }),
    prisma.emailLog.findFirst({
      where: { ownerId, type: "owner_workspace_restored", status: "sent" },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    }),
  ]);
  return {
    lastHoldAt: lastHold?.createdAt ?? null,
    lastRestoreAt: lastRestore?.createdAt ?? null,
  };
}

async function hasOpenHoldSms(ownerId: string): Promise<boolean> {
  const lastHold = await prisma.smsLog.findFirst({
    where: { ownerId, type: "sms_owner_billing_hold", status: { in: ["sent", "delivered", "deferred"] } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  if (!lastHold) return false;
  const lastRestore = await prisma.emailLog.findFirst({
    where: { ownerId, type: "owner_workspace_restored", status: "sent", createdAt: { gt: lastHold.createdAt } },
    select: { id: true },
  });
  return !lastRestore;
}

export async function notifyOwnerBillingHoldOnce(input: {
  ownerId: string;
  email?: string | null;
  ownerName?: string | null;
  salonName?: string | null;
  note?: string | null;
  smsOwner?: HoldNotifyOwner | null;
}): Promise<{ emailed: boolean; texted: boolean; skipped: boolean }> {
  const salon = input.salonName?.trim() || input.ownerName?.trim() || "your workspace";
  const ownerName = input.ownerName?.trim() || salon;
  const history = await loadHoldNoticeHistory(input.ownerId);
  const skipEmail = hasOpenHoldNoticeEpisode(history);
  let emailed = false;
  const to = input.email?.trim();
  if (to && !skipEmail) {
    const result = await sendOwnerPaymentHoldEmail({
      to,
      ownerName,
      salonName: salon,
      note: input.note,
      ownerId: input.ownerId,
    }).catch(() => ({ ok: false }));
    emailed = Boolean(result && "ok" in result ? result.ok : true);
  }

  let texted = false;
  if (input.smsOwner && !(await hasOpenHoldSms(input.ownerId))) {
    const sms = await sendOwnerAlertSms({
      owner: input.smsOwner,
      category: "billing",
      respectQuietHours: true,
      type: "sms_owner_billing_hold",
      body: `NXRENT: ${salon} is on payment hold. Update billing to keep workspace access active.`,
    }).catch(() => ({ ok: false }));
    texted = Boolean(sms.ok);
  }

  return { emailed, texted, skipped: skipEmail && !texted };
}

/** Atomically move ACTIVE → PAYMENT_REQUIRED, then send one hold notice for the episode. */
export async function placeOwnerOnBillingHoldOnce(input: {
  ownerId: string;
  note: string;
  email?: string | null;
  ownerName?: string | null;
  salonName?: string | null;
  smsOwner?: HoldNotifyOwner | null;
}): Promise<{ placed: boolean; emailed: boolean; texted: boolean }> {
  const updated = await prisma.salonOwner.updateMany({
    where: { id: input.ownerId, workspaceStanding: "ACTIVE" },
    data: {
      workspaceStanding: "PAYMENT_REQUIRED",
      workspaceStandingNote: input.note,
      workspaceStandingSetAt: new Date(),
    },
  });
  if (updated.count !== 1) {
    return { placed: false, emailed: false, texted: false };
  }
  const notice = await notifyOwnerBillingHoldOnce(input);
  return { placed: true, emailed: notice.emailed, texted: notice.texted };
}
