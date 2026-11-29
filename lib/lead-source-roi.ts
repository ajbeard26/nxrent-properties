import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { LEAD_SOURCE_LABELS, type LeadSource } from "@/lib/lead-attribution";

type LeadSourceRoiRow = {
  leadSource: string;
  label: string;
  utmCampaign: string | null;
  prospects: number;
  converted: number;
  conversionRate: number;
  activeRenters: number;
  collected: number;
};

export type LeadSourceRoiReport = {
  days: number | null;
  currency: string;
  rows: LeadSourceRoiRow[];
  totals: {
    prospects: number;
    converted: number;
    activeRenters: number;
    collected: number;
  };
  backfilled: number;
};

type CountAgg = {
  leadSource: string | null;
  utmCampaign: string | null;
  prospects?: bigint | number;
  converted?: bigint | number;
  activeRenters?: bigint | number;
  collected?: bigint | number | string;
};

function toNum(v: bigint | number | string | null | undefined): number {
  if (v == null) return 0;
  return Number(v);
}

function sourceLabel(source: string): string {
  if (source in LEAD_SOURCE_LABELS) {
    return LEAD_SOURCE_LABELS[source as LeadSource];
  }
  return source.replaceAll("_", " ");
}

function groupKey(leadSource: string, utmCampaign: string | null): string {
  return `${leadSource}\u0000${utmCampaign ?? ""}`;
}

/** Copy waitlist attribution onto converted renters that predate Tenant.leadSource. */
async function backfillTenantLeadAttributionFromWaitlist(ownerId: string): Promise<number> {
  const result = await prisma.$executeRaw(Prisma.sql`
    UPDATE "Tenant" AS t
    SET
      "leadSource" = w."leadSource",
      "leadSourceDetail" = w."leadSourceDetail",
      "leadSourceUrl" = w."leadSourceUrl",
      "utmSource" = w."utmSource",
      "utmMedium" = w."utmMedium",
      "utmCampaign" = w."utmCampaign"
    FROM "WaitlistEntry" AS w
    WHERE w."convertedTenantId" = t.id
      AND t."leadSource" IS NULL
      AND EXISTS (
        SELECT 1 FROM "Location" l
        WHERE l.id = t."locationId" AND l."ownerId" = ${ownerId}
      )
  `);
  return Number(result) || 0;
}

export async function buildLeadSourceRoiReport(opts: {
  ownerId: string;
  days?: number | null;
  currency?: string | null;
}): Promise<LeadSourceRoiReport> {
  const days =
    opts.days != null && Number.isFinite(opts.days) && opts.days > 0
      ? Math.min(Math.floor(opts.days), 3650)
      : null;
  const paidSince =
    days != null ? new Date(Date.now() - days * 24 * 60 * 60 * 1000) : null;

  const backfilled = await backfillTenantLeadAttributionFromWaitlist(opts.ownerId);

  const [prospectRows, renterRows, collectedRows] = await Promise.all([
    prisma.$queryRaw<CountAgg[]>(Prisma.sql`
      SELECT
        COALESCE(NULLIF(TRIM(w."leadSource"), ''), 'DIRECT') AS "leadSource",
        NULLIF(TRIM(w."utmCampaign"), '') AS "utmCampaign",
        COUNT(*)::bigint AS prospects,
        COUNT(*) FILTER (
          WHERE w.status = 'CONVERTED' OR w."convertedTenantId" IS NOT NULL
        )::bigint AS converted
      FROM "WaitlistEntry" w
      WHERE w."ownerId" = ${opts.ownerId}
        AND w.status <> 'REMOVED'
      GROUP BY 1, 2
    `),
    prisma.$queryRaw<CountAgg[]>(Prisma.sql`
      SELECT
        COALESCE(NULLIF(TRIM(t."leadSource"), ''), 'DIRECT') AS "leadSource",
        NULLIF(TRIM(t."utmCampaign"), '') AS "utmCampaign",
        COUNT(*) FILTER (WHERE t.status <> 'INACTIVE')::bigint AS "activeRenters"
      FROM "Tenant" t
      INNER JOIN "Location" l ON l.id = t."locationId"
      WHERE l."ownerId" = ${opts.ownerId}
      GROUP BY 1, 2
    `),
    prisma.$queryRaw<CountAgg[]>(Prisma.sql`
      SELECT
        COALESCE(NULLIF(TRIM(t."leadSource"), ''), 'DIRECT') AS "leadSource",
        NULLIF(TRIM(t."utmCampaign"), '') AS "utmCampaign",
        COALESCE(SUM(p.amount), 0) AS collected
      FROM "Payment" p
      INNER JOIN "Tenant" t ON t.id = p."tenantId"
      INNER JOIN "Location" l ON l.id = t."locationId"
      WHERE l."ownerId" = ${opts.ownerId}
        AND p."recordStatus"::text = 'CONFIRMED'
        AND (
          ${paidSince}::timestamptz IS NULL
          OR COALESCE(p."settledAt", p."createdAt") >= ${paidSince}
        )
      GROUP BY 1, 2
    `),
  ]);

  const map = new Map<
    string,
    {
      leadSource: string;
      utmCampaign: string | null;
      prospects: number;
      converted: number;
      activeRenters: number;
      collected: number;
    }
  >();

  function bucket(leadSourceRaw: string | null, utmCampaign: string | null) {
    const leadSource = leadSourceRaw || "DIRECT";
    const key = groupKey(leadSource, utmCampaign);
    let row = map.get(key);
    if (!row) {
      row = {
        leadSource,
        utmCampaign,
        prospects: 0,
        converted: 0,
        activeRenters: 0,
        collected: 0,
      };
      map.set(key, row);
    }
    return row;
  }

  for (const row of prospectRows) {
    const b = bucket(row.leadSource, row.utmCampaign);
    b.prospects = toNum(row.prospects);
    b.converted = toNum(row.converted);
  }
  for (const row of renterRows) {
    const b = bucket(row.leadSource, row.utmCampaign);
    b.activeRenters = toNum(row.activeRenters);
  }
  for (const row of collectedRows) {
    const b = bucket(row.leadSource, row.utmCampaign);
    b.collected = Math.round(toNum(row.collected) * 100) / 100;
  }

  const rows: LeadSourceRoiRow[] = [...map.values()]
    .map((row) => {
      const baseLabel = sourceLabel(row.leadSource);
      return {
        leadSource: row.leadSource,
        label: row.utmCampaign ? `${baseLabel} · ${row.utmCampaign}` : baseLabel,
        utmCampaign: row.utmCampaign,
        prospects: row.prospects,
        converted: row.converted,
        conversionRate:
          row.prospects > 0 ? Math.round((row.converted / row.prospects) * 1000) / 10 : 0,
        activeRenters: row.activeRenters,
        collected: row.collected,
      };
    })
    .sort(
      (a, b) =>
        b.collected - a.collected ||
        b.converted - a.converted ||
        b.prospects - a.prospects ||
        a.label.localeCompare(b.label),
    );

  const totals = rows.reduce(
    (acc, row) => {
      acc.prospects += row.prospects;
      acc.converted += row.converted;
      acc.activeRenters += row.activeRenters;
      acc.collected += row.collected;
      return acc;
    },
    { prospects: 0, converted: 0, activeRenters: 0, collected: 0 },
  );
  totals.collected = Math.round(totals.collected * 100) / 100;

  return {
    days,
    currency: (opts.currency || "USD").toUpperCase() === "CAD" ? "CAD" : "USD",
    rows,
    totals,
    backfilled,
  };
}
