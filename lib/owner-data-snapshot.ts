import type { Prisma } from "@/generated/prisma/client";
import { createHash, randomBytes } from "crypto";
import { hashPassword } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  SNAPSHOT_PRE_DELETE_KEEP_MS,
  SNAPSHOT_RETENTION_MS,
} from "@/lib/owner-account-closure";
import { purgeSalonOwnerAndUsers } from "@/lib/owner-purge";

const SNAPSHOT_VERSION = 1 as const;

type OwnerSnapshotPayloadV1 = {
  version: typeof SNAPSHOT_VERSION;
  exportedAt: string;
  ownerId: string;
  salonOwner: Record<string, unknown>;
  users: Record<string, unknown>[];
  lateFeePolicy: Record<string, unknown> | null;
  ownerCustomRoles: Record<string, unknown>[];
  ownerCustomRolePermissions: Record<string, unknown>[];
  locations: Record<string, unknown>[];
  suites: Record<string, unknown>[];
  tenants: Record<string, unknown>[];
  ownerTeamMembers: Record<string, unknown>[];
  ownerTeamInvites: Record<string, unknown>[];
  invoices: Record<string, unknown>[];
  payments: Record<string, unknown>[];
  messages: Record<string, unknown>[];
  workOrders: Record<string, unknown>[];
  supportTickets: Record<string, unknown>[];
  supportTicketReplies: Record<string, unknown>[];
  referrals: Record<string, unknown>[];
  billingRedemptions: Record<string, unknown>[];
  waitlistEntries: Record<string, unknown>[];
  tenantDocuments: Record<string, unknown>[];
  tenantScheduleCredits: Record<string, unknown>[];
  tenantPickedWorkDates: Record<string, unknown>[];
  tenantAccountCreditAdjustments: Record<string, unknown>[];
};

function toPlain<T>(row: T): Record<string, unknown> {
  return JSON.parse(JSON.stringify(row)) as Record<string, unknown>;
}

function toPlainUser<T extends { password?: string | null }>(row: T): Record<string, unknown> {
  const plain = toPlain(row);
  delete plain.password;
  return plain;
}

async function restoreUserPassword(stored: unknown): Promise<string> {
  if (typeof stored === "string" && stored.trim()) return stored;
  return hashPassword(randomBytes(32).toString("hex"));
}

async function buildOwnerSnapshotPayload(ownerId: string): Promise<OwnerSnapshotPayloadV1> {
  const salonOwnerRow = await prisma.salonOwner.findUniqueOrThrow({
    where: { id: ownerId },
    include: { user: true },
  });

  const { user: ownerUser, ...ownerScalars } = salonOwnerRow;
  const userById = new Map<string, Record<string, unknown>>();
  if (ownerUser) {
    userById.set(ownerUser.id, toPlainUser(ownerUser));
  }

  const [
    lateFeePolicy,
    locations,
    teamMembersJoined,
    teamInvites,
    customRolesJoined,
    billingRedemptions,
    referralsSent,
    referralReceivedList,
    waitlistEntries,
    messages,
    workOrders,
    supportTicketsJoined,
  ] = await Promise.all([
    prisma.lateFeePolicy.findUnique({ where: { ownerId } }),
    prisma.location.findMany({ where: { ownerId }, orderBy: { createdAt: "asc" } }),
    prisma.ownerTeamMember.findMany({
      where: { ownerId },
      include: { user: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.ownerTeamInvite.findMany({ where: { ownerId }, orderBy: { createdAt: "asc" } }),
    prisma.ownerCustomRole.findMany({
      where: { ownerId },
      include: { permissions: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.billingRedemption.findMany({ where: { ownerId }, orderBy: { createdAt: "asc" } }),
    prisma.referral.findMany({ where: { referrerOwnerId: ownerId }, orderBy: { createdAt: "asc" } }),
    prisma.referral.findMany({ where: { referredOwnerId: ownerId }, orderBy: { createdAt: "asc" } }),
    prisma.waitlistEntry.findMany({ where: { ownerId }, orderBy: { createdAt: "asc" } }),
    prisma.message.findMany({ where: { ownerId }, orderBy: { createdAt: "asc" } }),
    prisma.workOrder.findMany({ where: { ownerId }, orderBy: { createdAt: "asc" } }),
    prisma.supportTicket.findMany({
      where: { ownerId },
      include: { replies: { orderBy: { createdAt: "asc" } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  for (const tm of teamMembersJoined) {
    if (tm.user) userById.set(tm.user.id, toPlainUser(tm.user));
  }

  const ownerCustomRolePermissions: Record<string, unknown>[] = [];
  const ownerCustomRoles: Record<string, unknown>[] = [];
  for (const role of customRolesJoined) {
    const { permissions, ...roleRest } = role;
    ownerCustomRoles.push(toPlain(roleRest));
    for (const p of permissions) {
      ownerCustomRolePermissions.push(toPlain(p));
    }
  }

  const suites = await prisma.suite.findMany({
    where: { location: { ownerId } },
    orderBy: { createdAt: "asc" },
  });
  const suiteIds = suites.map((s) => s.id);

  const tenantsJoined = await prisma.tenant.findMany({
    where: { suiteId: { in: suiteIds } },
    include: { user: true },
    orderBy: { createdAt: "asc" },
  });

  const tenants: Record<string, unknown>[] = [];
  for (const t of tenantsJoined) {
    const { user: tu, ...trest } = t;
    if (tu) userById.set(tu.id, toPlainUser(tu));
    tenants.push(toPlain(trest));
  }

  const tenantIds = tenantsJoined.map((t) => t.id);

  const tenantTicketsJoined =
    tenantIds.length > 0
      ? await prisma.supportTicket.findMany({
          where: { tenantId: { in: tenantIds } },
          include: { replies: { orderBy: { createdAt: "asc" } } },
          orderBy: { createdAt: "asc" },
        })
      : [];

  const ticketById = new Map<string, { ticket: Record<string, unknown>; replies: Record<string, unknown>[] }>();
  const pushTicket = (raw: (typeof supportTicketsJoined)[0]) => {
    const { replies, ...ticketRest } = raw;
    const id = raw.id;
    if (!ticketById.has(id)) {
      ticketById.set(id, { ticket: toPlain(ticketRest), replies: replies.map((r) => toPlain(r)) });
    }
  };
  for (const st of supportTicketsJoined) pushTicket(st);
  for (const st of tenantTicketsJoined) pushTicket(st);

  const supportTickets: Record<string, unknown>[] = [];
  const supportTicketReplies: Record<string, unknown>[] = [];
  for (const { ticket, replies } of ticketById.values()) {
    supportTickets.push(ticket);
    supportTicketReplies.push(...replies);
  }

  const [invoices, payments, tenantDocuments, tenantScheduleCredits, tenantPickedWorkDates, tenantAccountCreditAdjustments] =
    tenantIds.length > 0
      ? await Promise.all([
          prisma.invoice.findMany({ where: { tenantId: { in: tenantIds } }, orderBy: { createdAt: "asc" } }),
          prisma.payment.findMany({ where: { tenantId: { in: tenantIds } }, orderBy: { createdAt: "asc" } }),
          prisma.tenantDocument.findMany({ where: { tenantId: { in: tenantIds } }, orderBy: { createdAt: "asc" } }),
          prisma.tenantScheduleCredit.findMany({ where: { tenantId: { in: tenantIds } }, orderBy: { createdAt: "asc" } }),
          prisma.tenantPickedWorkDate.findMany({ where: { tenantId: { in: tenantIds } }, orderBy: { createdAt: "asc" } }),
          prisma.tenantAccountCreditAdjustment.findMany({
            where: { tenantId: { in: tenantIds } },
            orderBy: { createdAt: "asc" },
          }),
        ])
      : [[], [], [], [], [], []];

  const referrals = [...referralsSent, ...referralReceivedList].filter(
    (r, i, arr) => arr.findIndex((x) => x.id === r.id) === i,
  );

  const ownerTeamMembers = teamMembersJoined.map((row) => {
    const { user, ...m } = row;
    void user;
    return toPlain(m);
  });

  return {
    version: SNAPSHOT_VERSION,
    exportedAt: new Date().toISOString(),
    ownerId,
    salonOwner: toPlain(ownerScalars),
    users: [...userById.values()],
    lateFeePolicy: lateFeePolicy ? toPlain(lateFeePolicy) : null,
    ownerCustomRoles,
    ownerCustomRolePermissions,
    locations: locations.map((l) => toPlain(l)),
    suites: suites.map((s) => toPlain(s)),
    tenants,
    ownerTeamMembers,
    ownerTeamInvites: teamInvites.map((i) => toPlain(i)),
    invoices: invoices.map((x) => toPlain(x)),
    payments: payments.map((x) => toPlain(x)),
    messages: messages.map((x) => toPlain(x)),
    workOrders: workOrders.map((x) => toPlain(x)),
    supportTickets,
    supportTicketReplies,
    referrals: referrals.map((x) => toPlain(x)),
    billingRedemptions: billingRedemptions.map((x) => toPlain(x)),
    waitlistEntries: waitlistEntries.map((x) => toPlain(x)),
    tenantDocuments: tenantDocuments.map((x) => toPlain(x)),
    tenantScheduleCredits: tenantScheduleCredits.map((x) => toPlain(x)),
    tenantPickedWorkDates: tenantPickedWorkDates.map((x) => toPlain(x)),
    tenantAccountCreditAdjustments: tenantAccountCreditAdjustments.map((x) => toPlain(x)),
  };
}

function hashSnapshotPayload(json: string): string {
  return createHash("sha256").update(json).digest("hex");
}

type PersistOwnerSnapshotResult = {
  id: string;
  bytes: number;
  /** True when latest backup already matches current data — no new row written. */
  skipped?: boolean;
};

/**
 * Save a workspace snapshot. Skips a new row when the payload matches the latest
 * backup for that owner (unless `force`).
 */
export async function persistOwnerSnapshot(
  ownerId: string,
  opts?: { force?: boolean },
): Promise<PersistOwnerSnapshotResult> {
  if (await prisma.workspaceClosureJob.findUnique({ where: { ownerId }, select: { id: true } })) throw new Error("Permanent closure forbids recovery snapshots");
  const payload = await buildOwnerSnapshotPayload(ownerId);
  const meta = await prisma.salonOwner.findUniqueOrThrow({
    where: { id: ownerId },
    select: { email: true, salonName: true },
  });
  // Normalize exportedAt so identical workspace data hashes the same across runs.
  const stablePayload = { ...payload, exportedAt: "" };
  const json = JSON.stringify(payload);
  const contentHash = hashSnapshotPayload(JSON.stringify(stablePayload));

  if (!opts?.force) {
    const latest = await prisma.salonOwnerSnapshot.findFirst({
      where: { ownerId },
      orderBy: { createdAt: "desc" },
      select: { id: true, contentHash: true, payload: true },
    });
    if (latest) {
      try {
        const latestHash =
          latest.contentHash ||
          hashSnapshotPayload(
            JSON.stringify({
              ...JSON.parse(latest.payload),
              exportedAt: "",
            }),
          );
        if (latestHash === contentHash) {
          if (!latest.contentHash) {
            await prisma.salonOwnerSnapshot.update({
              where: { id: latest.id },
              data: { contentHash },
            });
          }
          return { id: latest.id, bytes: json.length, skipped: true };
        }
      } catch {
        // Corrupt or legacy payload — write a fresh snapshot.
      }
    }
  }

  const row = await prisma.salonOwnerSnapshot.create({
    data: {
      ownerId,
      ownerEmail: meta.email,
      salonName: meta.salonName,
      payload: json,
      contentHash,
    },
  });
  return { id: row.id, bytes: json.length };
}

/**
 * Compact identical consecutive backups (keep newest of each hash streak),
 * then drop rows older than retention except:
 * - each owner's latest snapshot
 * - each owner's newest snapshot at least ~2 days older than their latest
 */
export async function pruneSnapshotsOlderThanRetention(): Promise<{
  deleted: number;
  compacted: number;
}> {
  let compacted = 0;
  const permanentOwners = (await prisma.workspaceClosureJob.findMany({ select: { ownerId: true } })).map((job) => job.ownerId);

  const ownerIds = await prisma.salonOwnerSnapshot.findMany({
    where: { ownerId: { notIn: permanentOwners } },
    distinct: ["ownerId"],
    select: { ownerId: true },
  });

  for (const { ownerId } of ownerIds) {
    const snaps = await prisma.salonOwnerSnapshot.findMany({
      where: { ownerId },
      orderBy: { createdAt: "desc" },
      select: { id: true, createdAt: true, contentHash: true, payload: true },
    });
    if (snaps.length <= 1) continue;

    // Drop older duplicates with the same content as a newer row.
    const seenHashes = new Set<string>();
    const duplicateIds: string[] = [];
    for (const snap of snaps) {
      let hash = snap.contentHash;
      if (!hash) {
        try {
          hash = hashSnapshotPayload(
            JSON.stringify({ ...JSON.parse(snap.payload), exportedAt: "" }),
          );
          await prisma.salonOwnerSnapshot.update({
            where: { id: snap.id },
            data: { contentHash: hash },
          });
        } catch {
          continue;
        }
      }
      if (seenHashes.has(hash)) {
        duplicateIds.push(snap.id);
      } else {
        seenHashes.add(hash);
      }
    }
    if (duplicateIds.length > 0) {
      const r = await prisma.salonOwnerSnapshot.deleteMany({
        where: { id: { in: duplicateIds } },
      });
      compacted += r.count;
    }
  }

  const cutoff = new Date(Date.now() - SNAPSHOT_RETENTION_MS);
  const oldRows = await prisma.salonOwnerSnapshot.findMany({
    where: { createdAt: { lt: cutoff }, ownerId: { notIn: permanentOwners } },
    select: { id: true, ownerId: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  if (oldRows.length === 0) {
    return { deleted: 0, compacted };
  }

  const byOwner = new Map<string, { id: string; createdAt: Date }[]>();
  for (const row of oldRows) {
    const list = byOwner.get(row.ownerId) ?? [];
    list.push({ id: row.id, createdAt: row.createdAt });
    byOwner.set(row.ownerId, list);
  }

  const protectedIds = new Set<string>();
  for (const ownerId of byOwner.keys()) {
    const allForOwner = await prisma.salonOwnerSnapshot.findMany({
      where: { ownerId },
      orderBy: { createdAt: "desc" },
      select: { id: true, createdAt: true },
    });
    if (allForOwner.length === 0) continue;
    const latest = allForOwner[0]!;
    protectedIds.add(latest.id);
    const sentinelBefore = new Date(latest.createdAt.getTime() - SNAPSHOT_PRE_DELETE_KEEP_MS);
    const prior = allForOwner.find((s) => s.createdAt.getTime() <= sentinelBefore.getTime());
    if (prior) protectedIds.add(prior.id);
  }

  const toDelete = oldRows.filter((r) => !protectedIds.has(r.id)).map((r) => r.id);
  let deleted = 0;
  if (toDelete.length > 0) {
    const r = await prisma.salonOwnerSnapshot.deleteMany({
      where: { id: { in: toDelete } },
    });
    deleted = r.count;
  }

  return { deleted, compacted };
}

/** Skip daily cron snapshot if we already took one in the last ~20 hours. */
export async function shouldSkipDailySnapshot(ownerId: string): Promise<boolean> {
  const latest = await prisma.salonOwnerSnapshot.findFirst({
    where: { ownerId },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  if (!latest) return false;
  return Date.now() - latest.createdAt.getTime() < 20 * 3600 * 1000;
}

function asDate(v: unknown): Date {
  if (v instanceof Date) return v;
  if (typeof v === "string" || typeof v === "number") return new Date(v);
  return new Date();
}

/** Restore snapshot into DB. Fails if salon owner id already exists unless replaceExisting. */
export async function restoreOwnerFromSnapshot(
  payload: OwnerSnapshotPayloadV1,
  opts: { replaceExisting: boolean },
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (payload.version !== SNAPSHOT_VERSION) {
    return { ok: false, error: "Unsupported snapshot version" };
  }

  const ownerId = String(payload.salonOwner.id ?? payload.ownerId);
  if (await prisma.workspaceClosureJob.findUnique({ where: { ownerId }, select: { id: true } })) return { ok: false, error: "This workspace was permanently closed. Deleted content cannot be restored." };
  if (await prisma.workspaceClosureRecord.findUnique({ where: { activeOwnerId: ownerId }, select: { id: true } })) return { ok: false, error: "Retained voluntary closure requires a new paid subscription; snapshot restore cannot bypass closure." };
  const existing = await prisma.salonOwner.findUnique({ where: { id: ownerId } });
  if (existing && !opts.replaceExisting) {
    return {
      ok: false,
      error: "Salon owner already exists. Pass replaceExisting to overwrite (destructive).",
    };
  }

  if (existing && opts.replaceExisting) {
    await purgeSalonOwnerAndUsers(ownerId);
  }

  try {
    await prisma.$transaction(
      async (tx) => {
        for (const u of payload.users) {
          await tx.user.create({
            data: {
              id: String(u.id),
              email: String(u.email),
              password: await restoreUserPassword(u.password),
              name: (u.name as string | null) ?? null,
              role: u.role as Prisma.UserCreateInput["role"],
              isActive: Boolean(u.isActive),
              createdAt: asDate(u.createdAt),
              updatedAt: asDate(u.updatedAt),
            },
          });
        }

        const so = { ...payload.salonOwner };
        delete so.user;
        so.closureRequestedAt = null;
        await tx.salonOwner.create({
          data: {
            ...(so as Prisma.SalonOwnerUncheckedCreateInput),
            createdAt: asDate(so.createdAt),
            updatedAt: asDate(so.updatedAt),
            weeklyDigestSentAt: so.weeklyDigestSentAt ? asDate(so.weeklyDigestSentAt) : null,
          },
        });

        if (payload.lateFeePolicy) {
          const l = payload.lateFeePolicy;
          await tx.lateFeePolicy.create({
            data: {
              ...(l as Prisma.LateFeePolicyUncheckedCreateInput),
              createdAt: asDate(l.createdAt),
              updatedAt: asDate(l.updatedAt),
            },
          });
        }

        for (const r of payload.ownerCustomRoles) {
          await tx.ownerCustomRole.create({
            data: {
              ...(r as Prisma.OwnerCustomRoleUncheckedCreateInput),
              createdAt: asDate(r.createdAt),
              updatedAt: asDate(r.updatedAt),
            },
          });
        }
        for (const p of payload.ownerCustomRolePermissions) {
          await tx.ownerCustomRolePermission.create({
            data: {
              ...(p as Prisma.OwnerCustomRolePermissionUncheckedCreateInput),
              createdAt: asDate(p.createdAt),
            },
          });
        }

        for (const l of payload.locations) {
          await tx.location.create({
            data: {
              ...(l as Prisma.LocationUncheckedCreateInput),
              createdAt: asDate(l.createdAt),
              updatedAt: asDate(l.updatedAt),
            },
          });
        }
        for (const s of payload.suites) {
          await tx.suite.create({
            data: {
              ...(s as Prisma.SuiteUncheckedCreateInput),
              createdAt: asDate(s.createdAt),
              updatedAt: asDate(s.updatedAt),
            },
          });
        }
        for (const t of payload.tenants) {
          await tx.tenant.create({
            data: {
              ...(t as Prisma.TenantUncheckedCreateInput),
              createdAt: asDate(t.createdAt),
              updatedAt: asDate(t.updatedAt),
              leaseAcknowledgedAt: t.leaseAcknowledgedAt ? asDate(t.leaseAcknowledgedAt) : null,
              leaseEndsAt: t.leaseEndsAt ? asDate(t.leaseEndsAt) : null,
            },
          });
        }

        for (const m of payload.ownerTeamMembers) {
          await tx.ownerTeamMember.create({
            data: {
              ...(m as Prisma.OwnerTeamMemberUncheckedCreateInput),
              createdAt: asDate(m.createdAt),
              updatedAt: asDate(m.updatedAt),
            },
          });
        }
        for (const inv of payload.ownerTeamInvites) {
          await tx.ownerTeamInvite.create({
            data: {
              ...(inv as Prisma.OwnerTeamInviteUncheckedCreateInput),
              expiresAt: asDate(inv.expiresAt),
              acceptedAt: inv.acceptedAt ? asDate(inv.acceptedAt) : null,
              createdAt: asDate(inv.createdAt),
              updatedAt: asDate(inv.updatedAt),
            },
          });
        }

        for (const inv of payload.invoices) {
          await tx.invoice.create({
            data: {
              ...(inv as Prisma.InvoiceUncheckedCreateInput),
              createdAt: asDate(inv.createdAt),
              updatedAt: asDate(inv.updatedAt),
              dueDate: inv.dueDate ? asDate(inv.dueDate) : null,
              paidAt: inv.paidAt ? asDate(inv.paidAt) : null,
            },
          });
        }
        for (const p of payload.payments) {
          await tx.payment.create({
            data: {
              ...(p as Prisma.PaymentUncheckedCreateInput),
              createdAt: asDate(p.createdAt),
              settledAt: p.settledAt ? asDate(p.settledAt) : null,
            },
          });
        }
        for (const m of payload.messages) {
          await tx.message.create({
            data: {
              ...(m as Prisma.MessageUncheckedCreateInput),
              createdAt: asDate(m.createdAt),
            },
          });
        }
        for (const w of payload.workOrders) {
          await tx.workOrder.create({
            data: {
              ...(w as Prisma.WorkOrderUncheckedCreateInput),
              createdAt: asDate(w.createdAt),
              updatedAt: asDate(w.updatedAt),
            },
          });
        }
        for (const t of payload.supportTickets) {
          await tx.supportTicket.create({
            data: {
              ...(t as Prisma.SupportTicketUncheckedCreateInput),
              createdAt: asDate(t.createdAt),
              updatedAt: asDate(t.updatedAt),
            },
          });
        }
        for (const r of payload.supportTicketReplies) {
          await tx.supportTicketReply.create({
            data: {
              ...(r as Prisma.SupportTicketReplyUncheckedCreateInput),
              createdAt: asDate(r.createdAt),
            },
          });
        }
        for (const r of payload.referrals) {
          await tx.referral.create({
            data: {
              ...(r as Prisma.ReferralUncheckedCreateInput),
              createdAt: asDate(r.createdAt),
              activatedAt: r.activatedAt ? asDate(r.activatedAt) : null,
            },
          });
        }
        for (const b of payload.billingRedemptions) {
          await tx.billingRedemption.create({
            data: {
              ...(b as Prisma.BillingRedemptionUncheckedCreateInput),
              createdAt: asDate(b.createdAt),
            },
          });
        }
        for (const w of payload.waitlistEntries) {
          await tx.waitlistEntry.create({
            data: {
              ...(w as Prisma.WaitlistEntryUncheckedCreateInput),
              createdAt: asDate(w.createdAt),
              updatedAt: asDate(w.updatedAt),
              desiredStart: w.desiredStart ? asDate(w.desiredStart) : null,
            },
          });
        }
        for (const d of payload.tenantDocuments) {
          await tx.tenantDocument.create({
            data: {
              ...(d as Prisma.TenantDocumentUncheckedCreateInput),
              createdAt: asDate(d.createdAt),
            },
          });
        }
        for (const c of payload.tenantScheduleCredits) {
          await tx.tenantScheduleCredit.create({
            data: {
              ...(c as Prisma.TenantScheduleCreditUncheckedCreateInput),
              creditDate: asDate(c.creditDate),
              createdAt: asDate(c.createdAt),
            },
          });
        }
        for (const p of payload.tenantPickedWorkDates) {
          await tx.tenantPickedWorkDate.create({
            data: {
              ...(p as Prisma.TenantPickedWorkDateUncheckedCreateInput),
              workDate: asDate(p.workDate),
              createdAt: asDate(p.createdAt),
            },
          });
        }
        for (const a of payload.tenantAccountCreditAdjustments) {
          await tx.tenantAccountCreditAdjustment.create({
            data: {
              ...(a as Prisma.TenantAccountCreditAdjustmentUncheckedCreateInput),
              createdAt: asDate(a.createdAt),
            },
          });
        }
      },
      { timeout: 120_000, maxWait: 60_000 },
    );
    return { ok: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Restore failed";
    return { ok: false, error: msg };
  }
}

export function parseSnapshotPayload(json: string): OwnerSnapshotPayloadV1 | null {
  try {
    const o = JSON.parse(json) as OwnerSnapshotPayloadV1;
    if (o?.version !== SNAPSHOT_VERSION || typeof o.ownerId !== "string") return null;
    return o;
  } catch {
    return null;
  }
}
