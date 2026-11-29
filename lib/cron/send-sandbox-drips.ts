import { prisma } from "@/lib/prisma";
import { getSmtpConfig, sendSandboxDripEmail } from "@/lib/email";
import { isDemoEmail } from "@/lib/demo-sandbox";
import { sandboxDaysLeft } from "@/lib/guided-sandbox";

function daysSince(createdAt: Date, now: Date): number {
  return Math.floor((now.getTime() - createdAt.getTime()) / (24 * 60 * 60 * 1000));
}

export async function sendSandboxDrips(): Promise<{
  ok: true;
  smtpEnabled: boolean;
  processed: number;
  sent1d: number;
  sent3d: number;
  sent6d: number;
  failed: number;
}> {
  const smtp = await getSmtpConfig();
  if (!smtp.enabled) {
    return { ok: true, smtpEnabled: false, processed: 0, sent1d: 0, sent3d: 0, sent6d: 0, failed: 0 };
  }

  const owners = await prisma.salonOwner.findMany({
    where: {
      isGuidedSandbox: true,
      sandboxConvertedAt: null,
      sandboxExpiresAt: { gt: new Date() },
      closureRequestedAt: null,
    },
    select: {
      id: true,
      email: true,
      name: true,
      salonName: true,
      createdAt: true,
      sandboxExpiresAt: true,
      sandboxDripDay1SentAt: true,
      sandboxDripDay3SentAt: true,
      sandboxDripDay6SentAt: true,
    },
  });

  const now = new Date();
  let processed = 0;
  let sent1d = 0;
  let sent3d = 0;
  let sent6d = 0;
  let failed = 0;

  for (const owner of owners) {
    const to = owner.email?.trim();
    // Instant previews use @nxrent.demo — no real inbox until Create My Workspace.
    if (!to || isDemoEmail(to)) continue;
    processed += 1;
    const age = daysSince(owner.createdAt, now);
    const daysLeft = sandboxDaysLeft(owner.sandboxExpiresAt, now);
    const first = owner.name?.trim() || "there";
    const salon = owner.salonName?.trim() || "your demo";

    const jobs: Array<{
      due: boolean;
      variant: "1d" | "3d" | "6d";
      field: "sandboxDripDay1SentAt" | "sandboxDripDay3SentAt" | "sandboxDripDay6SentAt";
      bump: () => void;
    }> = [
      {
        due: age >= 1 && !owner.sandboxDripDay1SentAt,
        variant: "1d",
        field: "sandboxDripDay1SentAt",
        bump: () => {
          sent1d += 1;
        },
      },
      {
        due: age >= 3 && !owner.sandboxDripDay3SentAt,
        variant: "3d",
        field: "sandboxDripDay3SentAt",
        bump: () => {
          sent3d += 1;
        },
      },
      {
        due: age >= 6 && !owner.sandboxDripDay6SentAt,
        variant: "6d",
        field: "sandboxDripDay6SentAt",
        bump: () => {
          sent6d += 1;
        },
      },
    ];

    for (const job of jobs) {
      if (!job.due) continue;
      try {
        const result = await sendSandboxDripEmail({
          to,
          variant: job.variant,
          ownerName: first,
          salonName: salon,
          daysLeft,
          ownerId: owner.id,
        });
        if (result.ok === false) {
          failed += 1;
          continue;
        }
        await prisma.salonOwner.update({
          where: { id: owner.id },
          data: { [job.field]: now },
        });
        job.bump();
      } catch {
        failed += 1;
      }
    }
  }

  return { ok: true, smtpEnabled: true, processed, sent1d, sent3d, sent6d, failed };
}
