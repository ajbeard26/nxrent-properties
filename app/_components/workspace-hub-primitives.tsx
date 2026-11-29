"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import {
  WorkspaceAttentionBar,
  type AttentionChip,
} from "@/app/_components/workspace-attention-bar";
import {
  WorkspaceHubKpiCard,
  type WorkspaceHubKpiItem,
} from "@/app/_components/workspace-hub-kpi-card";
import {
  WORKSPACE_HUB_BTN_PRIMARY_CLASS,
  WORKSPACE_HUB_BTN_SECONDARY_CLASS,
  WORKSPACE_HUB_CHROME_CLASS,
  WORKSPACE_KPI_GRID_2_CLASS,
  WORKSPACE_KPI_GRID_3_CLASS,
  WORKSPACE_KPI_GRID_4_CLASS,
  WORKSPACE_KPI_GRID_5_CLASS,
} from "@/lib/workspace-ui";

type HubChromeProps = {
  children: ReactNode;
  className?: string;
};

export function WorkspaceHubChromeShell({ children, className }: HubChromeProps) {
  return <div className={className ? `${WORKSPACE_HUB_CHROME_CLASS} ${className}` : WORKSPACE_HUB_CHROME_CLASS}>{children}</div>;
}

type KpiStripProps = {
  gridClass: string;
  count: number;
  loading: boolean;
  label?: string;
  children?: ReactNode;
};

export function WorkspaceHubKpiStrip({
  gridClass,
  count,
  loading,
  label = "Summary",
  children,
}: KpiStripProps) {
  return (
    <section aria-label={label} className={gridClass}>
      {loading
        ? Array.from({ length: count }).map((_, i) => (
            <div key={i} className="nx-workspace-kpi-card nx-workspace-kpi-card--skeleton" aria-hidden />
          ))
        : children}
    </section>
  );
}

function gridClassForCount(count: number) {
  if (count <= 2) return WORKSPACE_KPI_GRID_2_CLASS;
  if (count === 3) return WORKSPACE_KPI_GRID_3_CLASS;
  if (count >= 5) return WORKSPACE_KPI_GRID_5_CLASS;
  return WORKSPACE_KPI_GRID_4_CLASS;
}

type KpiBandProps = {
  items: WorkspaceHubKpiItem[];
  loading?: boolean;
  label?: string;
  /** Focus chips under the strip — only rendered when at least one count > 0. */
  chips?: AttentionChip[];
  className?: string;
};

/** Flat editorial KPI strip used from Overview through Waitlist. */
export function WorkspaceHubKpiBand({
  items,
  loading = false,
  label = "Summary",
  chips,
  className = "",
}: KpiBandProps) {
  const count = Math.max(items.length, 1);
  const visibleChips = (chips ?? []).filter((chip) => chip.count > 0);

  return (
    <div className={`nx-workspace-kpi-band space-y-3 ${className}`.trim()}>
      <WorkspaceHubKpiStrip
        gridClass={gridClassForCount(count)}
        count={count}
        loading={loading}
        label={label}
      >
        {items.map((item) => (
          <WorkspaceHubKpiCard
            key={item.key}
            icon={item.icon}
            label={item.label}
            value={item.value}
            sub={item.sub}
            accent={item.accent ?? "slate"}
            progressPct={item.progressPct}
            href={item.href}
          />
        ))}
      </WorkspaceHubKpiStrip>
      {visibleChips.length > 0 ? (
        <WorkspaceAttentionBar chips={visibleChips} emptyLabel="" label="Focus" />
      ) : null}
    </div>
  );
}

type ButtonProps = {
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  onClick?: () => void;
  type?: "button" | "submit";
};

export function WorkspaceHubPrimaryButton({
  children,
  className,
  disabled,
  onClick,
  type = "button",
}: ButtonProps) {
  return (
    <button
      type={type}
      className={className ? `${WORKSPACE_HUB_BTN_PRIMARY_CLASS} ${className}` : WORKSPACE_HUB_BTN_PRIMARY_CLASS}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function WorkspaceHubSecondaryButton({
  children,
  className,
  disabled,
  onClick,
  type = "button",
}: ButtonProps) {
  return (
    <button
      type={type}
      className={className ? `${WORKSPACE_HUB_BTN_SECONDARY_CLASS} ${className}` : WORKSPACE_HUB_BTN_SECONDARY_CLASS}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

type LinkProps = {
  href: string;
  children: ReactNode;
  className?: string;
};

export function WorkspaceHubSecondaryLink({ href, children, className }: LinkProps) {
  return (
    <Link
      href={href}
      className={className ? `${WORKSPACE_HUB_BTN_SECONDARY_CLASS} ${className}` : WORKSPACE_HUB_BTN_SECONDARY_CLASS}
    >
      {children}
    </Link>
  );
}
