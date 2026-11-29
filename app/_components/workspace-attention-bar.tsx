"use client";

import Link from "next/link";
import { CheckCircle2, ChevronRight, X, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

type AttentionChipTone = "rose" | "amber" | "sky" | "emerald" | "slate";

export type AttentionChip = {
  key: string;
  label: string;
  count: number;
  icon?: LucideIcon;
  tone?: AttentionChipTone;
  href?: string;
  onClick?: () => void;
  active?: boolean;
};

type AttentionMetric = {
  key?: string;
  value: ReactNode;
  label: string;
  /** Optional helper under the label (e.g. "0 of 1 suites"). */
  detail?: string;
  tone?: "default" | "rose" | "amber" | "emerald";
};

export type WorkspaceAttentionBarProps = {
  loading?: boolean;
  /** Structured healthy metrics (preferred). */
  metrics?: AttentionMetric[];
  /** Fallback freeform summary when metrics are not provided. */
  summary?: ReactNode;
  chips?: AttentionChip[];
  emptyLabel?: string;
  onClear?: () => void;
  label?: string;
  className?: string;
  /** Use admin token-friendly chip borders (zinc/teal). */
  variant?: "workspace" | "admin";
  /** Optional outer card chrome (off by default; admin wrappers can enable). */
  framed?: boolean;
};

function chipToneClass(tone: AttentionChipTone, active: boolean, variant: "workspace" | "admin") {
  if (variant === "admin") {
    if (tone === "rose") {
      return active
        ? "border-rose-300 bg-rose-100 text-rose-900"
        : "border-rose-200 bg-rose-50/90 text-rose-800 hover:bg-rose-50";
    }
    if (tone === "amber") {
      return active
        ? "border-amber-300 bg-amber-50 text-amber-950"
        : "border-amber-200 bg-amber-50/90 text-amber-900 hover:bg-amber-50";
    }
    if (tone === "emerald") {
      return active
        ? "border-emerald-300 bg-emerald-100 text-emerald-950"
        : "border-emerald-200 bg-emerald-50/90 text-emerald-900 hover:bg-emerald-50";
    }
    if (tone === "sky") {
      return active
        ? "border-indigo-300 bg-indigo-100 text-indigo-950"
        : "border-indigo-200 bg-indigo-50/90 text-indigo-900 hover:bg-indigo-50";
    }
    return active
      ? "border-zinc-300 bg-zinc-100 text-zinc-950"
      : "border-zinc-200 bg-zinc-50 text-zinc-800 hover:bg-zinc-100";
  }

  if (tone === "rose") {
    return active
      ? "border-rose-300 bg-rose-50 text-rose-900"
      : "border-rose-200/80 bg-transparent text-rose-800 hover:bg-rose-50/70";
  }
  if (tone === "amber") {
    return active
      ? "border-amber-300 bg-amber-50 text-amber-900"
      : "border-amber-200/80 bg-transparent text-amber-800 hover:bg-amber-50/70";
  }
  if (tone === "sky") {
    return active
      ? "border-blue-300 bg-blue-50 text-blue-950"
      : "border-blue-200/80 bg-transparent text-blue-800 hover:bg-blue-50/70";
  }
  if (tone === "emerald") {
    return active
      ? "border-emerald-300 bg-emerald-50 text-emerald-950"
      : "border-emerald-200/80 bg-transparent text-emerald-900 hover:bg-emerald-50/70";
  }
  return active
    ? "border-slate-300 bg-slate-50 text-slate-950"
    : "border-slate-200/80 bg-transparent text-slate-700 hover:bg-slate-50/80";
}

function valueToneClass(tone: AttentionMetric["tone"], variant: "workspace" | "admin") {
  if (tone === "rose") return "text-rose-700";
  if (tone === "amber") return "text-amber-600";
  if (tone === "emerald") return variant === "admin" ? "text-emerald-700" : "text-emerald-700";
  return variant === "admin" ? "text-zinc-950" : "text-slate-950";
}

function WorkspaceMetricTiles({
  metrics,
  variant = "workspace",
  className = "",
}: {
  metrics: AttentionMetric[];
  variant?: "workspace" | "admin";
  className?: string;
}) {
  if (!metrics.length) return null;
  const labelCls = variant === "admin" ? "text-zinc-500" : "text-slate-500";
  const detailCls = variant === "admin" ? "text-zinc-400" : "text-slate-400";
  const ruleCls = variant === "admin" ? "bg-zinc-200/80" : "bg-slate-200/80";

  return (
    <div
      className={`nx-metric-tiles flex min-w-0 flex-wrap items-stretch gap-y-3 ${className}`.trim()}
      role="list"
    >
      {metrics.map((metric, index) => (
        <div
          key={metric.key ?? `${metric.label}-${index}`}
          className="nx-metric-tile flex min-w-0 items-stretch"
          role="listitem"
        >
          {index > 0 ? (
            <span
              className={`mx-3 hidden w-px self-stretch sm:mx-3.5 sm:block ${ruleCls}`}
              aria-hidden
            />
          ) : null}
          <div
            className={
              variant === "admin"
                ? "min-w-[5.5rem] max-w-[10rem] pr-1 sm:min-w-[6.25rem]"
                : "min-w-[6.5rem] max-w-[12rem] pr-1 sm:min-w-[7.5rem]"
            }
          >
            <p className={`text-[11px] font-medium leading-none ${labelCls}`}>{metric.label}</p>
            <p
              className={`mt-1.5 text-[1.5rem] font-semibold leading-none tracking-tight tabular-nums ${valueToneClass(
                metric.tone,
                variant,
              )}`}
            >
              {metric.value}
            </p>
            {metric.detail ? (
              <p className={`mt-1.5 text-[11px] leading-snug ${detailCls}`}>{metric.detail}</p>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}

export function WorkspaceAttentionBar({
  loading = false,
  metrics,
  summary,
  chips = [],
  emptyLabel = "You're caught up.",
  onClear,
  label = "Focus",
  className = "",
  variant = "workspace",
  framed = false,
}: WorkspaceAttentionBarProps) {
  const visibleChips = chips.filter((chip) => chip.count > 0);
  const hasActive = visibleChips.some((chip) => chip.active);
  const hasMetrics = Boolean(metrics?.length);
  const hasSummary = Boolean(summary) || hasMetrics;

  const shell = !framed
    ? ""
    : variant === "admin"
      ? "rounded-2xl border border-zinc-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
      : "rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.035)]";
  const pad = framed ? "px-3.5 py-3.5 sm:px-4" : "";
  const mutedText = variant === "admin" ? "text-zinc-500" : "text-slate-500";
  const clearHover =
    variant === "admin"
      ? "hover:bg-zinc-100 hover:text-zinc-800"
      : "hover:bg-slate-100 hover:text-slate-800";
  const skeletonBg = variant === "admin" ? "bg-zinc-100" : "bg-slate-100";
  const calmIcon =
    variant === "admin" ? "bg-blue-50 text-blue-700" : "bg-emerald-50 text-emerald-700";
  const focusRail =
    variant === "admin" ? "border-zinc-200" : "border-slate-200";

  const chipButtons = visibleChips.map((chip) => {
    const Icon = chip.icon;
    const active = Boolean(chip.active);
    const tone = chip.tone ?? "slate";
    const interactive = Boolean(chip.href || chip.onClick);
    const classNameChip = `group inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium transition ${chipToneClass(
      tone,
      active,
      variant,
    )} ${interactive ? "cursor-pointer" : "cursor-default"}`;
    const body = (
      <>
        {Icon ? <Icon className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={2} aria-hidden /> : null}
        <span className="tabular-nums text-[13px] font-semibold">{chip.count}</span>
        <span className="truncate">{chip.label}</span>
        {chip.href ? (
          <ChevronRight
            className="h-3.5 w-3.5 shrink-0 opacity-40 transition group-hover:translate-x-0.5 group-hover:opacity-70"
            aria-hidden
          />
        ) : null}
      </>
    );
    if (chip.href) {
      return (
        <Link key={chip.key} href={chip.href} className={classNameChip}>
          {body}
        </Link>
      );
    }
    return (
      <button
        key={chip.key}
        type="button"
        onClick={chip.onClick}
        aria-pressed={chip.onClick ? active : undefined}
        disabled={!chip.onClick}
        className={classNameChip}
      >
        {body}
      </button>
    );
  });

  if (!loading && !hasSummary && visibleChips.length > 0) {
    return (
      <section className={`nx-attention-bar nx-attention-bar--chips ${className}`.trim()} aria-label={label}>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <p className={`text-[11px] font-medium ${mutedText}`}>{label}</p>
          {chipButtons}
          {hasActive && onClear ? (
            <button
              type="button"
              onClick={onClear}
              className={`inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] font-medium ${mutedText} transition ${clearHover}`}
            >
              <X className="h-3 w-3" aria-hidden />
              Clear
            </button>
          ) : null}
        </div>
      </section>
    );
  }

  if (!loading && !hasSummary && visibleChips.length === 0) {
    if (!emptyLabel) return null;
    return (
      <section className={`nx-attention-bar ${className}`.trim()} aria-label={label}>
        <div className={`flex items-center gap-2 ${mutedText}`}>
          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${calmIcon}`}>
            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
          </span>
          <p className="text-[13px] leading-snug">{emptyLabel}</p>
        </div>
      </section>
    );
  }

  return (
    <section
      className={`nx-attention-bar ${shell} ${pad} ${className}`.trim()}
      aria-label={label}
    >
      {loading ? (
        <div className="flex flex-wrap gap-8" aria-hidden>
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="min-w-[7rem] space-y-2">
              <span className={`block h-2.5 w-14 animate-pulse rounded ${skeletonBg}`} />
              <span className={`block h-7 w-20 animate-pulse rounded ${skeletonBg}`} />
            </div>
          ))}
        </div>
      ) : (
        <div
          className={`flex flex-col gap-3 ${
            visibleChips.length > 0 ? "lg:flex-row lg:items-stretch lg:gap-5" : ""
          }`}
        >
          <div className="min-w-0 flex-1">
            {hasMetrics ? (
              <WorkspaceMetricTiles metrics={metrics!} variant={variant} />
            ) : summary ? (
              <div className={`nx-attention-bar__summary text-[13px] leading-relaxed ${mutedText}`}>
                {summary}
              </div>
            ) : null}
          </div>

          {visibleChips.length > 0 ? (
            <div
              className={`flex min-w-0 flex-col justify-center gap-2 lg:max-w-[17rem] lg:shrink-0 lg:border-l lg:pl-5 ${focusRail}`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className={`text-[11px] font-medium ${mutedText}`}>{label}</p>
                {hasActive && onClear ? (
                  <button
                    type="button"
                    onClick={onClear}
                    className={`inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] font-medium ${mutedText} transition ${clearHover}`}
                  >
                    <X className="h-3 w-3" aria-hidden />
                    Clear
                  </button>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-1.5">{chipButtons}</div>
            </div>
          ) : emptyLabel ? (
            <div className={`flex items-center gap-2 lg:max-w-[15rem] ${mutedText}`}>
              <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${calmIcon}`}>
                <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
              </span>
              <p className="text-[12px] leading-snug">{emptyLabel}</p>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
