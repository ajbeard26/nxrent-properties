/** Off-host deletion ledger export / disaster-recovery replay. No provider calls.
 * Use the repository's server-only loader for standalone scripts. Replay is
 * dry-run by default; --apply must be approved for the target environment. */
import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import { prisma } from "../lib/prisma";
import { retainUntil, CLOSURE_FEEDBACK_RETENTION_DAYS } from "../lib/customer-eligibility-policy";

async function main() {
  const [mode, file, ...flags] = process.argv.slice(2);
  if (!file || !["export", "replay"].includes(mode)) throw new Error("Usage: workspace-deletion-ledger.ts export|replay <file.json> [--apply]");
  if (mode === "export") {
    const records = await prisma.workspaceClosureJob.findMany({ select: { ownerId: true, createdAt: true, completedAt: true, legalHold: true } });
    await fs.writeFile(path.resolve(file), JSON.stringify({ version: 1, exportedAt: new Date(), records }, null, 2), { mode: 0o600 });
    console.log(`Exported ${records.length} deletion markers. Store this ledger independently of application backups.`);
    return;
  }
  const ledger = JSON.parse(await fs.readFile(path.resolve(file), "utf8"));
  if (ledger.version !== 1 || !Array.isArray(ledger.records)) throw new Error("Invalid deletion ledger");
  for (const record of ledger.records) {
    if (typeof record.ownerId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(record.ownerId) || !Number.isFinite(Date.parse(record.createdAt)) || typeof record.legalHold !== "boolean") throw new Error("Invalid deletion marker");
    const owner = await prisma.salonOwner.findUnique({ where: { id: record.ownerId }, select: { id: true, email: true, userId: true } });
    const existing = await prisma.workspaceClosureJob.findUnique({ where: { ownerId: record.ownerId }, select: { completedAt: true } });
    if (!owner || existing && !record.completedAt) continue;
    if (existing?.completedAt && owner.email === `closed+${record.ownerId}@retired.nxrent.invalid` && !owner.userId) continue;
    console.log(`${flags.includes("--apply") ? "Requeue" : "Would requeue"} restored workspace ${record.ownerId}`);
    if (!flags.includes("--apply")) continue;
    await prisma.$transaction(async (tx) => {
      await tx.salonOwner.update({ where: { id: record.ownerId }, data: { closureRequestedAt: new Date(record.createdAt), closureReason: "PERMANENT_OWNER_REQUESTED", workspaceStanding: "SUSPENDED", workspaceStandingNote: "Permanent workspace closure: disaster-recovery deletion replay pending", publicPageEnabled: false, publicPageSlug: null, waitlistPublicToken: null, outboundWebhookEnabled: false } });
      const members = await tx.ownerTeamMember.findMany({ where: { ownerId: record.ownerId }, select: { userId: true } });
      if (owner.userId) await tx.user.update({ where: { id: owner.userId }, data: { sessionVersion: { increment: 1 } } });
      await tx.workspaceClosureJob.upsert({ where: { ownerId: record.ownerId }, create: { ownerId: record.ownerId, createdAt: new Date(record.createdAt), revokedMemberUserIds: members.map((m) => m.userId), reason: "disaster_recovery_replay", feedbackExpiresAt: retainUntil(new Date(), CLOSURE_FEEDBACK_RETENTION_DAYS), legalHold: record.legalHold }, update: {
        status: "queued", completedAt: null, verifiedAt: null, contentDeletedAt: null, filesDeletedAt: null,
        cancellationConfirmedAt: null, credentialsRevokedAt: null, financialArchivedAt: null, nextAttemptAt: new Date(),
        leaseToken: null, leaseUntil: null, legalHold: record.legalHold,
        revokedMemberUserIds: members.map((m) => m.userId),
      } });
    });
  }
}
main().finally(() => prisma.$disconnect());
