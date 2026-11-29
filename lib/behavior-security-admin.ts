import "server-only";
import { prisma } from "@/lib/prisma";
import { BEHAVIOR_SECURITY_DEFAULTS } from "@/lib/behavior-security-defaults";
import type { Prisma } from "@/generated/prisma/client";

export type BehaviorAlertListFilters = {
  scope?: "UBA" | "UEBA" | "ALL";
  status?: "OPEN" | "ACKNOWLEDGED" | "RESOLVED" | "ALL";
  severity?: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" | "ALL";
  entityType?: string;
  q?: string;
  from?: Date | null;
  to?: Date | null;
  ownerId?: string | null;
  take?: number;
};

function buildWhere(filters: BehaviorAlertListFilters): Prisma.BehaviorSecurityAlertWhereInput {
  const where: Prisma.BehaviorSecurityAlertWhereInput = {};
  if (filters.scope && filters.scope !== "ALL") where.scope = filters.scope;
  if (filters.status && filters.status !== "ALL") where.status = filters.status;
  if (filters.severity && filters.severity !== "ALL") where.severity = filters.severity;
  if (filters.entityType && filters.entityType !== "ALL") where.entityType = filters.entityType;
  if (filters.ownerId) where.ownerId = filters.ownerId;
  if (filters.from || filters.to) {
    where.triggeredAt = {
      ...(filters.from ? { gte: filters.from } : {}),
      ...(filters.to ? { lte: filters.to } : {}),
    };
  }
  const q = filters.q?.trim();
  if (q) {
    where.OR = [
      { ruleTitle: { contains: q, mode: "insensitive" } },
      { observedSummary: { contains: q, mode: "insensitive" } },
      { entityLabel: { contains: q, mode: "insensitive" } },
      { ruleId: { contains: q, mode: "insensitive" } },
    ];
  }
  return where;
}

export function serializeBehaviorAlert(row: {
  id: string;
  fingerprint: string;
  scope: string;
  severity: string;
  status: string;
  ruleId: string;
  ruleTitle: string;
  ruleExplanation: string;
  observedSummary: string;
  expectedSummary: string | null;
  sparseData: boolean;
  entityType: string;
  entityId: string | null;
  entityLabel: string | null;
  userId: string | null;
  ownerId: string | null;
  triggeredAt: Date;
  lastSeenAt: Date;
  eventCount: number;
  supportingEvents: unknown;
  relatedEntityLabels: unknown;
  acknowledgedAt: Date | null;
  acknowledgedByEmail: string | null;
  resolvedAt: Date | null;
  resolvedByEmail: string | null;
  reviewNote: string | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    fingerprint: row.fingerprint,
    scope: row.scope,
    severity: row.severity,
    status: row.status,
    ruleId: row.ruleId,
    ruleTitle: row.ruleTitle,
    ruleExplanation: row.ruleExplanation,
    observedSummary: row.observedSummary,
    expectedSummary: row.expectedSummary,
    sparseData: row.sparseData,
    entityType: row.entityType,
    entityId: row.entityId,
    entityLabel: row.entityLabel,
    userId: row.userId,
    ownerId: row.ownerId,
    triggeredAt: row.triggeredAt.toISOString(),
    lastSeenAt: row.lastSeenAt.toISOString(),
    eventCount: row.eventCount,
    supportingEvents: Array.isArray(row.supportingEvents) ? row.supportingEvents : [],
    relatedEntityLabels: Array.isArray(row.relatedEntityLabels) ? row.relatedEntityLabels : [],
    acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null,
    acknowledgedByEmail: row.acknowledgedByEmail,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    resolvedByEmail: row.resolvedByEmail,
    reviewNote: row.reviewNote,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listBehaviorAlerts(filters: BehaviorAlertListFilters) {
  const take = Math.min(Math.max(filters.take ?? 75, 1), 200);
  const rows = await prisma.behaviorSecurityAlert.findMany({
    where: buildWhere(filters),
    orderBy: [{ status: "asc" }, { triggeredAt: "desc" }],
    take,
  });
  return rows.map(serializeBehaviorAlert);
}

export async function getBehaviorAlertById(id: string, ownerId?: string | null) {
  const row = await prisma.behaviorSecurityAlert.findFirst({
    where: {
      id,
      ...(ownerId ? { ownerId } : {}),
    },
  });
  return row ? serializeBehaviorAlert(row) : null;
}

export async function reviewBehaviorAlert(opts: {
  id: string;
  status: "ACKNOWLEDGED" | "RESOLVED" | "OPEN";
  note?: string | null;
  reviewerEmail: string;
  ownerId?: string | null;
}) {
  const existing = await prisma.behaviorSecurityAlert.findFirst({
    where: {
      id: opts.id,
      ...(opts.ownerId ? { ownerId: opts.ownerId } : {}),
    },
    select: { id: true },
  });
  if (!existing) return null;

  const now = new Date();
  const data: Prisma.BehaviorSecurityAlertUpdateInput = {
    status: opts.status,
    reviewNote: opts.note?.trim().slice(0, 500) || null,
  };
  if (opts.status === "ACKNOWLEDGED") {
    data.acknowledgedAt = now;
    data.acknowledgedByEmail = opts.reviewerEmail;
  }
  if (opts.status === "RESOLVED") {
    data.resolvedAt = now;
    data.resolvedByEmail = opts.reviewerEmail;
    data.acknowledgedAt = now;
    data.acknowledgedByEmail = opts.reviewerEmail;
  }
  if (opts.status === "OPEN") {
    data.acknowledgedAt = null;
    data.acknowledgedByEmail = null;
    data.resolvedAt = null;
    data.resolvedByEmail = null;
  }

  const row = await prisma.behaviorSecurityAlert.update({
    where: { id: opts.id },
    data,
  });
  return serializeBehaviorAlert(row);
}

export async function loadBehaviorSecurityOverview(ownerId?: string | null) {
  const ownerFilter = ownerId ? { ownerId } : {};
  const [openBySeverity, recent, lastEvent, totals, signalGaps] = await Promise.all([
    prisma.behaviorSecurityAlert.groupBy({
      by: ["severity"],
      where: { status: "OPEN", ...ownerFilter },
      _count: { _all: true },
    }),
    prisma.behaviorSecurityAlert.findMany({
      where: { ...ownerFilter },
      orderBy: { triggeredAt: "desc" },
      take: 8,
    }),
    prisma.authSecurityEvent.findFirst({
      where: ownerId ? { ownerId } : undefined,
      orderBy: { occurredAt: "desc" },
      select: { occurredAt: true, kind: true },
    }),
    prisma.behaviorSecurityAlert.groupBy({
      by: ["scope", "status"],
      where: { ...ownerFilter },
      _count: { _all: true },
    }),
    Promise.resolve({
      apiCredentials: "Not tracked — no API credential entity telemetry in this release.",
      serviceAccounts: "Not tracked — NXRENT does not model dedicated service-account principals yet.",
      sessionGraph:
        "Limited — session correlation uses auth event timing + device fingerprints, not a full session graph.",
      geoPrecise: "Approximate country/region only when request geo headers are present.",
    }),
  ]);

  const severityCounts = {
    CRITICAL: 0,
    HIGH: 0,
    MEDIUM: 0,
    LOW: 0,
  };
  for (const row of openBySeverity) {
    if (row.severity in severityCounts) {
      severityCounts[row.severity as keyof typeof severityCounts] = row._count._all;
    }
  }

  const openTotal = Object.values(severityCounts).reduce((a, b) => a + b, 0);
  const ubaOpen = totals
    .filter((t) => t.scope === "UBA" && t.status === "OPEN")
    .reduce((a, t) => a + t._count._all, 0);
  const uebaOpen = totals
    .filter((t) => t.scope === "UEBA" && t.status === "OPEN")
    .reduce((a, t) => a + t._count._all, 0);

  return {
    openTotal,
    severityCounts,
    ubaOpen,
    uebaOpen,
    lastEventAt: lastEvent?.occurredAt?.toISOString() ?? null,
    lastEventKind: lastEvent?.kind ?? null,
    recentActivity: recent.map(serializeBehaviorAlert),
    signalGaps,
    defaults: BEHAVIOR_SECURITY_DEFAULTS,
    liveRules: [
      {
        id: "uba.failed_logins",
        scope: "UBA",
        title: "Repeated failed sign-ins",
        live: true,
      },
      {
        id: "uba.first_device",
        scope: "UBA",
        title: "First-seen device sign-in",
        live: true,
      },
      {
        id: "uba.unusual_hour",
        scope: "UBA",
        title: "Sign-in outside usual hours",
        live: true,
        note: "Requires enough prior successful sign-ins; sparse accounts are skipped.",
      },
      {
        id: "ueba.fail_then_success",
        scope: "UEBA",
        title: "Successful sign-in after repeated failures",
        live: true,
      },
      {
        id: "ueba.first_device_privileged",
        scope: "UEBA",
        title: "Privileged change after first-seen device",
        live: true,
      },
    ],
  };
}
