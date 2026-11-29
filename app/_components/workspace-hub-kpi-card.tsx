"use client";

import Link from "next/link";
import type { LucideIcon } from "lucide-react";

export type WorkspaceKpiAccent =
  | "gold"
  | "amber"
  | "slate"
  | "stone"
  | "emerald"
  | "sky"
  | "indigo"
  | "orange"
  | "rose";

export type WorkspaceHubKpiItem = {
  key: string;
  icon: LucideIcon;
  label: string;
  value: string;
  sub?: string;
  accent?: WorkspaceKpiAccent;
  progressPct?: number;
  href?: string;
};

type Props = {
  icon: LucideIcon;
  label: string;
  value: string;
  /** Optional helper under the value; omit for compact hub strips. */
  sub?: string;
  accent?: WorkspaceKpiAccent;
  progressPct?: number;
  href?: string;
};

/** Map loud accents to quieter icon tones; rose stays for danger. */
function quietIconAccent(accent: WorkspaceKpiAccent): string {
  if (accent === "rose") return "rose";
  if (accent === "gold" || accent === "amber" || accent === "orange") return "amber";
  if (accent === "emerald") return "slate";
  if (accent === "sky" || accent === "indigo") return "slate";
  return "slate";
}

export function WorkspaceHubKpiCard({
  icon: Icon,
  label,
  value,
  sub,
  accent = "slate",
  progressPct,
  href,
}: Props) {
  const iconAccent = quietIconAccent(accent);
  const pct =
    typeof progressPct === "number" ? Math.min(100, Math.max(0, progressPct)) : null;
  const subText = sub?.trim() ?? "";
  const valueTone = accent === "rose" ? " nx-workspace-kpi-card__value--rose" : "";

  const content = (
    <>
      <div className="nx-workspace-kpi-card__head">
        <div className="nx-workspace-kpi-card__copy">
          <p className="nx-workspace-kpi-card__label">{label}</p>
          <p className={`nx-workspace-kpi-card__value${valueTone}`}>{value}</p>
        </div>
        <div className={`nx-workspace-kpi-card__icon nx-workspace-kpi-card__icon--${iconAccent}`}>
          <Icon className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden />
        </div>
      </div>
      {subText ? <p className="nx-workspace-kpi-card__sub">{subText}</p> : null}
      {pct !== null ? (
        <div className="nx-workspace-kpi-card__progress" aria-hidden>
          <span style={{ width: `${pct}%` }} />
        </div>
      ) : null}
    </>
  );

  return href ? (
    <Link href={href} className="nx-workspace-kpi-card nx-workspace-kpi-card--link">
      {content}
    </Link>
  ) : (
    <article className="nx-workspace-kpi-card">{content}</article>
  );
}
