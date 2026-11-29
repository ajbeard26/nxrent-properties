import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUserLite } from "@/lib/session";
import { gateAndRequireOwnerCtx } from "@/lib/owner-workspace-api";
import {
  agreementMonthlySendLimit,
  canUseAgreementEnvelopes,
  getSignPlusConfig,
  isAgreementsFeatureEnabled,
} from "@/lib/agreements/feature";
import {
  AGREEMENT_STATUS_VALUES,
  agreementStatusLabel,
  agreementTypeLabel,
  isAgreementStatus,
  type AgreementKpiKey,
} from "@/lib/agreements/status";

const PAGE_SIZE_DEFAULT = 25;
const PAGE_SIZE_MAX = 100;
const EXPIRING_WITHIN_DAYS = 30;

function positiveInt(raw: string | null, fallback: number) {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : fallback;
}

/**
 * GET /api/agreements — owner list + KPI shell for Documents & Agreements.
 * Query: q, status, tenantId, page, pageSize, sort=activity|created|expires|title, direction=asc|desc
 */
export async function GET(req: Request) {
  const user = await getSessionUserLite();
  const access = await gateAndRequireOwnerCtx(req, user, "tenants.read");
  if ("error" in access) return access.error;

  const featureOn = await isAgreementsFeatureEnabled();
  if (!featureOn) {
    return NextResponse.json(
      { error: "Documents & Agreements is not enabled for this workspace yet.", code: "FEATURE_DISABLED" },
      { status: 403 },
    );
  }

  const owner = await prisma.salonOwner.findUnique({
    where: { id: access.ctx.ownerId },
    select: {
      id: true,
      selectedPlan: true,
      salonName: true,
      name: true,
      signPlusActive: true,
    },
  });
  if (!owner) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (!canUseAgreementEnvelopes(owner.selectedPlan)) {
    return NextResponse.json(
      { error: "Documents & Agreements requires Growth or Scale.", code: "PLAN_REQUIRED" },
      { status: 403 },
    );
  }

  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  const tenantId = (url.searchParams.get("tenantId") ?? "").trim();
  const propertyLeaseId = (url.searchParams.get("propertyLeaseId") ?? "").trim();
  const statusRaw = (url.searchParams.get("status") ?? "").trim().toUpperCase();
  const statusFilter = statusRaw && statusRaw !== "ALL" && isAgreementStatus(statusRaw) ? statusRaw : null;
  const page = positiveInt(url.searchParams.get("page"), 1);
  const pageSize = Math.min(PAGE_SIZE_MAX, Math.max(5, positiveInt(url.searchParams.get("pageSize"), PAGE_SIZE_DEFAULT)));
  const sort = url.searchParams.get("sort") ?? "activity";
  const direction = url.searchParams.get("direction") === "asc" ? "asc" : "desc";

  const ownerId = owner.id;
  const now = new Date();
  const expiringBefore = new Date(now.getTime() + EXPIRING_WITHIN_DAYS * 24 * 60 * 60 * 1000);

  const where: Prisma.AgreementDocumentWhereInput = {
    ownerId,
    archivedAt: statusFilter === "ARCHIVED" ? { not: null } : null,
  };

  if (propertyLeaseId) {
    where.propertyLeaseId = propertyLeaseId;
  }

  if (tenantId) {
    where.AND = [
      {
        OR: [
          { tenantId },
          { recipients: { some: { tenantId, role: "RENTER" } } },
        ],
      },
    ];
  }

  if (statusFilter && statusFilter !== "ARCHIVED") {
    where.status = statusFilter;
  } else if (!statusFilter) {
    where.status = { not: "ARCHIVED" };
  }

  if (q) {
    const search: Prisma.AgreementDocumentWhereInput = {
      OR: [
        { title: { contains: q, mode: "insensitive" } },
        { agreementType: { contains: q, mode: "insensitive" } },
        { tenant: { name: { contains: q, mode: "insensitive" } } },
        { tenant: { email: { contains: q, mode: "insensitive" } } },
      ],
    };
    where.AND = [...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []), search];
  }

  const orderBy: Prisma.AgreementDocumentOrderByWithRelationInput =
    sort === "created"
      ? { createdAt: direction }
      : sort === "expires"
        ? { expiresAt: direction }
        : sort === "title"
          ? { title: direction }
          : { lastActivityAt: direction };

  const window30d = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [
    total,
    rows,
    statusGroups,
    expiringCount,
    signPlusConfig,
    usage,
    completedLast30,
    declinedLast30,
    sentLast30,
    completedTimingRows,
  ] = await Promise.all([
    prisma.agreementDocument.count({ where }),
    prisma.agreementDocument.findMany({
      where,
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        title: true,
        agreementType: true,
        status: true,
        createdAt: true,
        expiresAt: true,
        sentAt: true,
        completedAt: true,
        lastActivityAt: true,
        tenant: { select: { id: true, name: true, email: true } },
        recipients: {
          select: { id: true, name: true, email: true, role: true, status: true, signOrder: true },
          orderBy: [{ signOrder: "asc" }, { createdAt: "asc" }],
        },
      },
    }),
    prisma.agreementDocument.groupBy({
      by: ["status"],
      where: { ownerId, archivedAt: null },
      _count: { _all: true },
    }),
    prisma.agreementDocument.count({
      where: {
        ownerId,
        archivedAt: null,
        status: { in: ["AWAITING", "PARTIAL", "COMPLETED"] },
        expiresAt: { gte: now, lte: expiringBefore },
      },
    }),
    getSignPlusConfig(),
    (() => {
      const yearMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
      return prisma.agreementSignatureUsage.findUnique({
        where: { ownerId_yearMonth: { ownerId, yearMonth } },
        select: { sentCount: true, yearMonth: true },
      });
    })(),
    prisma.agreementDocument.count({
      where: { ownerId, status: "COMPLETED", completedAt: { gte: window30d } },
    }),
    prisma.agreementDocument.count({
      where: { ownerId, status: "DECLINED", lastActivityAt: { gte: window30d } },
    }),
    prisma.agreementDocument.count({
      where: { ownerId, sentAt: { gte: window30d } },
    }),
    prisma.agreementDocument.findMany({
      where: {
        ownerId,
        status: "COMPLETED",
        completedAt: { gte: window30d },
        sentAt: { not: null },
      },
      take: 200,
      select: { sentAt: true, completedAt: true },
    }),
  ]);

  const statusCounts: Record<string, number> = Object.fromEntries(
    AGREEMENT_STATUS_VALUES.map((s) => [s, 0]),
  );
  let totalActive = 0;
  for (const g of statusGroups) {
    statusCounts[g.status] = g._count._all;
    if (g.status !== "ARCHIVED") totalActive += g._count._all;
  }

  const kpis: Record<AgreementKpiKey, number> = {
    total: totalActive,
    draft: statusCounts.DRAFT ?? 0,
    awaiting: statusCounts.AWAITING ?? 0,
    partial: statusCounts.PARTIAL ?? 0,
    completed: statusCounts.COMPLETED ?? 0,
    expiring: expiringCount,
    expired: statusCounts.EXPIRED ?? 0,
    declined: statusCounts.DECLINED ?? 0,
    canceled: statusCounts.CANCELED ?? 0,
  };

  const monthlyLimit = agreementMonthlySendLimit(
    owner.selectedPlan,
    owner.signPlusActive,
    signPlusConfig.extraMonthlySends,
  );
  const sentThisPeriod = usage?.sentCount ?? 0;

  const salonName = owner.salonName?.trim() || owner.name?.trim() || "Salon";

  let avgDaysToComplete: number | null = null;
  const durations: number[] = [];
  for (const row of completedTimingRows) {
    if (!row.sentAt || !row.completedAt) continue;
    const days = (row.completedAt.getTime() - row.sentAt.getTime()) / (24 * 60 * 60 * 1000);
    if (days >= 0 && days < 365) durations.push(days);
  }
  if (durations.length > 0) {
    avgDaysToComplete = Math.round((durations.reduce((a, b) => a + b, 0) / durations.length) * 10) / 10;
  }
  const completionRate =
    sentLast30 > 0 ? Math.round((completedLast30 / sentLast30) * 100) : null;

  return NextResponse.json({
    featureEnabled: true,
    salonName,
    kpis,
    analytics: {
      windowDays: 30,
      sentLast30,
      completedLast30,
      declinedLast30,
      completionRate,
      avgDaysToComplete,
    },
    usage: {
      sentThisPeriod,
      monthlyLimit,
      remaining: Math.max(0, monthlyLimit - sentThisPeriod),
      yearMonth: usage?.yearMonth ?? `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`,
      signPlusActive: owner.signPlusActive,
      signPlusPriceCents: signPlusConfig.priceCents,
      signPlusExtraMonthlySends: signPlusConfig.extraMonthlySends,
    },
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    documents: rows.map((doc) => ({
      id: doc.id,
      title: doc.title,
      salonName,
      renterName: doc.tenant?.name ?? doc.recipients.find((r) => r.role === "RENTER")?.name ?? null,
      renterEmail: doc.tenant?.email ?? doc.recipients.find((r) => r.role === "RENTER")?.email ?? null,
      tenantId: doc.tenant?.id ?? null,
      agreementType: doc.agreementType,
      agreementTypeLabel: agreementTypeLabel(doc.agreementType),
      status: doc.status,
      statusLabel: agreementStatusLabel(doc.status),
      createdAt: doc.createdAt.toISOString(),
      expiresAt: doc.expiresAt?.toISOString() ?? null,
      sentAt: doc.sentAt?.toISOString() ?? null,
      completedAt: doc.completedAt?.toISOString() ?? null,
      lastActivityAt: doc.lastActivityAt.toISOString(),
      recipients: doc.recipients,
      actions: availableActions(doc.status),
    })),
  });
}

function availableActions(status: string) {
  const isDraft = status === "DRAFT";
  const isOpen = status === "AWAITING" || status === "PARTIAL";
  const isFinal = status === "COMPLETED";
  return {
    preview: true,
    editDraft: isDraft,
    duplicate: true,
    sendForSignature: isDraft,
    downloadPdf: isFinal,
    viewHistory: !isDraft,
    cancelPending: isOpen,
    archive: status !== "ARCHIVED",
  };
}
