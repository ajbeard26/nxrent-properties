import { prisma } from "@/lib/prisma";
import { getSmtpConfig, sendGoogleOnboardingNudgeEmail } from "@/lib/email";

/**
 * Email owners who signed up with Google but never finished `/onboarding/google`.
 * Runs on a schedule (see /api/cron/google-onboarding-nudge). SMTP must be enabled.
 */
export async function sendGoogleOnboardingNudges() {
  const smtp = await getSmtpConfig();
  if (!smtp.enabled || !smtp.host || !smtp.user || !smtp.pass) {
    return { ok: false, skipped: true, reason: "smtp_disabled", sent: 0 };
  }

  const now = Date.now();
  const minAgeMs = 30 * 60 * 1000;
  const maxAgeMs = 7 * 24 * 60 * 60 * 1000;
  const after = new Date(now - maxAgeMs);
  const before = new Date(now - minAgeMs);

  const owners = await prisma.salonOwner.findMany({
    where: {
      closureRequestedAt: null,
      googleSignupStartedAt: { not: null, gte: after, lte: before },
      onboardingCompleted: false,
      onboardingNudgeEmailSentAt: null,
      user: { googleSub: { not: null }, isActive: true },
    },
    include: {
      user: { select: { email: true, name: true } },
    },
    take: 80,
  });

  let sent = 0;
  const errors: string[] = [];

  for (const o of owners) {
    const email = (o.email || o.user?.email || "").trim().toLowerCase();
    if (!email) continue;
    try {
      const r = await sendGoogleOnboardingNudgeEmail({
        to: email,
        ownerName: o.name?.trim() || o.user?.name?.trim() || "there",
        ownerId: o.id,
      });
      if (!r.ok) {
        errors.push(`${email}: ${r.error || "send failed"}`);
        continue;
      }
      await prisma.salonOwner.update({
        where: { id: o.id },
        data: { onboardingNudgeEmailSentAt: new Date() },
      });
      sent += 1;
    } catch (e) {
      errors.push(`${email}: ${e instanceof Error ? e.message : "error"}`);
    }
  }

  return { ok: true, sent, candidates: owners.length, errors: errors.slice(0, 5) };
}
