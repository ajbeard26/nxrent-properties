import { runWorkspaceClosures } from "@/lib/workspace-closure-service";
import { prisma } from "@/lib/prisma";
import { runPermanentWorkspaceClosures } from "@/lib/permanent-workspace-closure";
import {
  OWNER_PURGE_DAYS,
  OWNER_REACTIVATION_DAYS,
  isEligibleForPurge,
} from "@/lib/owner-account-closure";
import {
  persistOwnerSnapshot,
  pruneSnapshotsOlderThanRetention,
  shouldSkipDailySnapshot,
} from "@/lib/owner-data-snapshot";
import { purgeSalonOwnerAndUsers } from "@/lib/owner-purge";
import { OWNER_UNVERIFIED_PURGE_MS } from "@/lib/owner-email-verification";
import { isOwnerSignupVerificationEnabled } from "@/lib/platform-policy";
import { DEMO_EMAIL_DOMAIN, DEMO_RETENTION_MS } from "@/lib/demo-sandbox";
import { sendOwnerWorkspaceClosedFinalEmail } from "@/lib/email";

/**
 * Daily owner lifecycle: compact unchanged duplicate snapshots, prune past 90 days
 * (always keep latest + ~2-day-prior per owner), purge demos / unverified / closed
 * owners past 7 days, and create rolling snapshots for active owners.
 */
export async function runOwnerLifecycle(): Promise<{
  pruned: number;
  snapshotsCompacted: number;
  purgedCount: number;
  purged: string[];
  purgeErrors: { ownerId: string; error: string }[];
  finalClosedEmailsSent: number;
  finalClosedEmailErrors: { ownerId: string; error: string }[];
  snapshots: { ownerId: string; snapshotId?: string; skipped?: boolean; error?: string }[];
}> {
  await runWorkspaceClosures();
  await runPermanentWorkspaceClosures();
  const { deleted: pruned, compacted: snapshotsCompacted } = await pruneSnapshotsOlderThanRetention();

  const purged: string[] = [];
  const purgeErrors: { ownerId: string; error: string }[] = [];
  let finalClosedEmailsSent = 0;
  const finalClosedEmailErrors: { ownerId: string; error: string }[] = [];

  // Purge expired @nxrent.demo demos (2-hour window, including Glow live previews)
  const demoCutoff = new Date(Date.now() - DEMO_RETENTION_MS);
  const staleDemoOwners = await prisma.salonOwner.findMany({
    where: {
      OR: [
        { email: { endsWith: DEMO_EMAIL_DOMAIN }, createdAt: { lt: demoCutoff } },
        {
          isGuidedSandbox: true,
          sandboxConvertedAt: null,
          OR: [
            { sandboxExpiresAt: { lt: new Date() } },
            { sandboxExpiresAt: null, createdAt: { lt: demoCutoff } },
          ],
        },
      ],
    },
    select: { id: true },
  });
  for (const row of staleDemoOwners) {
    try {
      await purgeSalonOwnerAndUsers(row.id);
      purged.push(row.id);
    } catch (e) {
      purgeErrors.push({ ownerId: row.id, error: e instanceof Error ? e.message : "demo purge failed" });
    }
  }

  // Purge unverified signups past retention (when verification is enabled)
  if (await isOwnerSignupVerificationEnabled()) {
    const cutoff = new Date(Date.now() - OWNER_UNVERIFIED_PURGE_MS);
    const staleUnverified = await prisma.salonOwner.findMany({
      where: {
        userId: { not: null },
        user: {
          role: "OWNER",
          ownerEmailVerifiedAt: null,
          createdAt: { lt: cutoff },
          OR: [
            { signupStatus: "PENDING_EMAIL_VERIFICATION" },
            { ownerVerifyCodeHash: { not: null } },
          ],
        },
      },
      select: { id: true },
    });
    for (const row of staleUnverified) {
      try {
        await purgeSalonOwnerAndUsers(row.id);
        purged.push(row.id);
      } catch (e) {
        purgeErrors.push({ ownerId: row.id, error: e instanceof Error ? e.message : "unverified purge failed" });
      }
    }
  }

  // Purge owners past 7-day closure window (email final notice first for real salons)
  const closureOwners = await prisma.salonOwner.findMany({
    where: { closureRequestedAt: { not: null }, closureReason: { notIn: ["PERMANENT_OWNER_REQUESTED", "VOLUNTARY_OWNER_REQUESTED"] } },
    select: {
      id: true,
      email: true,
      name: true,
      salonName: true,
      closureRequestedAt: true,
      user: { select: { email: true } },
    },
  });
  for (const o of closureOwners) {
    if (!o.closureRequestedAt || !isEligibleForPurge(o.closureRequestedAt)) continue;

    const isDemo = o.email.toLowerCase().endsWith(DEMO_EMAIL_DOMAIN);
    if (!isDemo) {
      const to = o.user?.email?.trim() || o.email?.trim() || "";
      if (to) {
        const already = await prisma.emailLog.findFirst({
          where: {
            ownerId: o.id,
            type: "owner_workspace_closed_final",
            status: "sent",
            createdAt: { gte: o.closureRequestedAt },
          },
          select: { id: true },
        });
        if (!already) {
          try {
            const send = await sendOwnerWorkspaceClosedFinalEmail({
              to,
              ownerName: o.name?.trim() || o.salonName?.trim() || "there",
              salonName: o.salonName?.trim() || o.name?.trim() || "your workspace",
              ownerId: o.id,
              reactivationDays: OWNER_REACTIVATION_DAYS,
              purgeDays: OWNER_PURGE_DAYS,
            });
            if (send.ok) {
              finalClosedEmailsSent += 1;
            } else {
              finalClosedEmailErrors.push({
                ownerId: o.id,
                error: send.error || "final closed email failed",
              });
            }
          } catch (e) {
            finalClosedEmailErrors.push({
              ownerId: o.id,
              error: e instanceof Error ? e.message : "final closed email failed",
            });
          }
        }
      }
    }

    try {
      await persistOwnerSnapshot(o.id);
    } catch (e) {
      purgeErrors.push({
        ownerId: o.id,
        error: `pre-purge snapshot failed: ${e instanceof Error ? e.message : "unknown"}`,
      });
      continue;
    }
    try {
      await purgeSalonOwnerAndUsers(o.id);
      purged.push(o.id);
    } catch (e) {
      purgeErrors.push({ ownerId: o.id, error: e instanceof Error ? e.message : "purge failed" });
    }
  }

  // Rolling snapshots for active owners
  const activeOwners = await prisma.salonOwner.findMany({
    where: { closureRequestedAt: null, email: { not: { endsWith: DEMO_EMAIL_DOMAIN } } },
    select: { id: true },
  });
  const snapshots: { ownerId: string; snapshotId?: string; skipped?: boolean; error?: string }[] = [];
  for (const o of activeOwners) {
    if (await shouldSkipDailySnapshot(o.id)) {
      snapshots.push({ ownerId: o.id, skipped: true });
      continue;
    }
    try {
      const r = await persistOwnerSnapshot(o.id);
      snapshots.push({
        ownerId: o.id,
        snapshotId: r.id,
        ...(r.skipped ? { skipped: true } : {}),
      });
    } catch (e) {
      snapshots.push({ ownerId: o.id, error: e instanceof Error ? e.message : "snapshot failed" });
    }
  }

  return {
    pruned,
    snapshotsCompacted,
    purgedCount: purged.length,
    purged,
    purgeErrors,
    finalClosedEmailsSent,
    finalClosedEmailErrors,
    snapshots,
  };
}
