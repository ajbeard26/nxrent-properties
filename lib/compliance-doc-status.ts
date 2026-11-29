/** Client-safe expiry status for renter vault compliance docs (COI, license, CE). */

export type ComplianceKind = "INSURANCE" | "LICENSE" | "CE";
export type ComplianceTraffic = "current" | "expiring" | "expired" | "missing";

export type ComplianceSnapshot = {
  status: ComplianceTraffic;
  expiresAt: string | null;
  daysUntilExpiry: number | null;
};

export const COMPLIANCE_EXPIRING_DAYS = 30;

const KIND_META: Record<
  ComplianceKind,
  { short: string; noun: string; missing: string }
> = {
  INSURANCE: { short: "COI", noun: "insurance", missing: "No COI" },
  LICENSE: { short: "License", noun: "license", missing: "No license" },
  CE: { short: "CE", noun: "CE hours", missing: "No CE" },
};

function isComplianceKind(raw: string | null | undefined): raw is ComplianceKind {
  return raw === "INSURANCE" || raw === "LICENSE" || raw === "CE";
}

export function documentRequiresExpiry(category: string | null | undefined): boolean {
  return isComplianceKind(category);
}

export function expiryRequiredMessage(category: string | null | undefined): string | null {
  if (category === "INSURANCE") {
    return "Certificate of insurance (COI) uploads require an expiration date.";
  }
  if (category === "LICENSE") {
    return "Professional license uploads require an expiration date.";
  }
  if (category === "CE") {
    return "Continuing education uploads require an expiration date.";
  }
  return null;
}

function toMs(expiresAt: Date | string | null | undefined): number | null {
  if (!expiresAt) return null;
  const ms = expiresAt instanceof Date ? expiresAt.getTime() : new Date(expiresAt).getTime();
  return Number.isNaN(ms) ? null : ms;
}

export function summarizeComplianceDocs(
  docs: { expiresAt: Date | string | null }[],
  nowMs = Date.now(),
): ComplianceSnapshot {
  if (!docs.length) {
    return { status: "missing", expiresAt: null, daysUntilExpiry: null };
  }

  const withExpiry = docs
    .map((d) => {
      const ms = toMs(d.expiresAt);
      return ms == null ? null : { ms, iso: new Date(ms).toISOString() };
    })
    .filter((row): row is { ms: number; iso: string } => Boolean(row))
    .sort((a, b) => b.ms - a.ms);

  const current = docs.filter((d) => {
    const ms = toMs(d.expiresAt);
    return ms == null || ms > nowMs;
  });

  if (current.length > 0) {
    const datedCurrent = current
      .map((d) => toMs(d.expiresAt))
      .filter((ms): ms is number => ms != null)
      .sort((a, b) => a - b);
    const nextMs = datedCurrent[0] ?? null;
    const days = nextMs != null ? Math.ceil((nextMs - nowMs) / (1000 * 60 * 60 * 24)) : null;
    const expiring = days !== null && days >= 0 && days <= COMPLIANCE_EXPIRING_DAYS;
    return {
      status: expiring ? "expiring" : "current",
      expiresAt: nextMs != null ? new Date(nextMs).toISOString() : (withExpiry[0]?.iso ?? null),
      daysUntilExpiry: days,
    };
  }

  const latest = withExpiry[0] ?? null;
  return {
    status: "expired",
    expiresAt: latest?.iso ?? null,
    daysUntilExpiry: latest != null ? Math.ceil((latest.ms - nowMs) / (1000 * 60 * 60 * 24)) : null,
  };
}

export function complianceTrafficPill(
  kind: ComplianceKind,
  snapshot: Pick<ComplianceSnapshot, "status" | "daysUntilExpiry">,
): { label: string; className: string } {
  const meta = KIND_META[kind];
  if (snapshot.status === "missing") {
    return {
      label: meta.missing,
      className:
        "rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-500",
    };
  }
  if (snapshot.status === "expired") {
    return {
      label: `${meta.short} expired`,
      className:
        "rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700",
    };
  }
  if (snapshot.status === "expiring") {
    const days = snapshot.daysUntilExpiry;
    const when = days === 0 ? "today" : days === 1 ? "1d" : `${days}d`;
    return {
      label: `${meta.short} ${when}`,
      className:
        "rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800",
    };
  }
  return {
    label: `${meta.short} OK`,
    className:
      "rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700",
  };
}
