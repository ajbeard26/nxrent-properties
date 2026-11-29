import { prisma } from "@/lib/prisma";
import { getSmtpConfig, sendNxrentOwnerAnniversaryEmail } from "@/lib/email";
import { DEMO_EMAIL_DOMAIN } from "@/lib/demo-sandbox";
import { getNxrentOwnerAnniversaryEmailBodyResolved } from "@/lib/nxrent-owner-anniversary-email";

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

/** `YYYY-MM-DD` for this anniversary occurrence in UTC (join month/day + today’s year). */
function utcAnniversaryKeyThisYear(join: Date, now: Date): string | null {
  const m = join.getUTCMonth();
  const d = join.getUTCDate();
  if (now.getUTCMonth() !== m || now.getUTCDate() !== d) return null;
  return `${now.getUTCFullYear()}-${pad2(m + 1)}-${pad2(d)}`;
}

/** On this UTC calendar day, how many NXRENT “birthdays” have passed (0 on first join anniversary day in year of signup). */
function nxrentAnniversaryYearIndex(join: Date, now: Date): number {
  if (now.getUTCMonth() !== join.getUTCMonth() || now.getUTCDate() !== join.getUTCDate()) return -1;
  return now.getUTCFullYear() - join.getUTCFullYear();
}

type SendNxrentOwnerAnniversariesResult = {
  ok: true;
  smtpEnabled: boolean;
  processed: number;
  sent: number;
  skippedNotAnniversary: number;
  skippedAlreadySent: number;
  skippedTooNew: number;
  failed: number;
};

/**
 * Daily cron: on each SalonOwner’s UTC join month/day (after the first full year),
 * send one thank-you email using the admin-configured body (Email tools).
 */
export async function sendNxrentOwnerAnniversaryEmails(): Promise<SendNxrentOwnerAnniversariesResult> {
  const smtp = await getSmtpConfig();
  if (!smtp.enabled) {
    return {
      ok: true,
      smtpEnabled: false,
      processed: 0,
      sent: 0,
      skippedNotAnniversary: 0,
      skippedAlreadySent: 0,
      skippedTooNew: 0,
      failed: 0,
    };
  }

  const bodyText = await getNxrentOwnerAnniversaryEmailBodyResolved();
  const now = new Date();

  const owners = await prisma.salonOwner.findMany({
    where: {
      closureRequestedAt: null,
      email: { not: { endsWith: DEMO_EMAIL_DOMAIN } },
    },
    select: {
      id: true,
      email: true,
      name: true,
      salonName: true,
      createdAt: true,
      nxrentPlatformAnniversaryLastKey: true,
    },
  });

  let sent = 0;
  let skippedNotAnniversary = 0;
  let skippedAlreadySent = 0;
  let skippedTooNew = 0;
  let failed = 0;

  for (const o of owners) {
    const key = utcAnniversaryKeyThisYear(o.createdAt, now);
    if (!key) {
      skippedNotAnniversary += 1;
      continue;
    }
    if (nxrentAnniversaryYearIndex(o.createdAt, now) < 1) {
      skippedTooNew += 1;
      continue;
    }
    if (o.nxrentPlatformAnniversaryLastKey === key) {
      skippedAlreadySent += 1;
      continue;
    }

    const displayName = o.name?.trim() || o.salonName?.trim() || "there";
    const r = await sendNxrentOwnerAnniversaryEmail({
      to: o.email,
      ownerName: displayName,
      bodyText,
      ownerId: o.id,
    });
    if (r.ok) {
      sent += 1;
      await prisma.salonOwner.update({
        where: { id: o.id },
        data: { nxrentPlatformAnniversaryLastKey: key },
      });
    } else {
      failed += 1;
    }
  }

  return {
    ok: true,
    smtpEnabled: true,
    processed: owners.length,
    sent,
    skippedNotAnniversary,
    skippedAlreadySent,
    skippedTooNew,
    failed,
  };
}
