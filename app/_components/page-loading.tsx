import { WORKSPACE_PANEL_CLASS } from "@/lib/workspace-ui";

type PageLoadingVariant = "hub" | "list" | "form" | "compact";

type PageLoadingProps = {
  title?: string;
  subtitle?: string;
  className?: string;
  minHeight?: string;
  showHeading?: boolean;
  /** Visual layout of the skeleton. Default matches owner hub dashboards. */
  variant?: PageLoadingVariant;
};

function Bone({ className = "" }: { className?: string }) {
  return <div className={`nx-skeleton ${className}`.trim()} aria-hidden />;
}

function StatusLine({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="nx-loading-status-dot" aria-hidden />
      <div className="min-w-0">
        <p className="truncate text-[13px] font-semibold text-slate-800">{title}</p>
        {subtitle ? <p className="mt-0.5 truncate text-xs text-slate-500">{subtitle}</p> : null}
      </div>
    </div>
  );
}

function HubSkeleton() {
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((item) => (
          <div
            key={item}
            className={`${WORKSPACE_PANEL_CLASS} flex h-[5.5rem] flex-col justify-between p-4`}
          >
            <Bone className="h-2.5 w-16" />
            <Bone className="h-7 w-20" />
            <Bone className="h-2.5 w-24 max-w-full" />
          </div>
        ))}
      </div>
      <div className={`${WORKSPACE_PANEL_CLASS} overflow-hidden`}>
        <div className="flex items-center gap-3 border-b border-slate-200/80 px-4 py-3.5">
          <Bone className="h-9 min-w-0 flex-1 rounded-[var(--nx-radius-btn,10px)]" />
          <Bone className="h-9 w-28 shrink-0 rounded-[var(--nx-radius-btn,10px)]" />
        </div>
        <div className="space-y-0 px-4">
          {[0, 1, 2, 3].map((item) => (
            <div
              key={item}
              className="flex min-h-14 items-center gap-3 border-b border-slate-100 py-3 last:border-b-0"
            >
              <Bone className="h-9 w-9 shrink-0 rounded-[10px]" />
              <div className="min-w-0 flex-1 space-y-2">
                <Bone className="h-3.5 w-40 max-w-full" />
                <Bone className="h-2.5 w-56 max-w-[80%]" />
              </div>
              <Bone className="hidden h-6 w-16 rounded-full sm:block" />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function ListSkeleton() {
  return (
    <div className={`${WORKSPACE_PANEL_CLASS} overflow-hidden`}>
      <div className="space-y-0 px-4">
        {[0, 1, 2, 3, 4].map((item) => (
          <div
            key={item}
            className="flex min-h-[3.25rem] items-center gap-3 border-b border-slate-100 py-3 last:border-b-0"
          >
            <Bone className="h-8 w-8 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2">
              <Bone className="h-3.5 w-44 max-w-full" />
              <Bone className="h-2.5 w-32 max-w-[70%]" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function FormSkeleton() {
  return (
    <div className={`${WORKSPACE_PANEL_CLASS} space-y-4 p-5 sm:p-6`}>
      {[0, 1, 2].map((item) => (
        <div key={item} className="space-y-2">
          <Bone className="h-2.5 w-24" />
          <Bone className="h-10 w-full rounded-[var(--nx-radius-btn,10px)]" />
        </div>
      ))}
      <div className="flex gap-2 pt-2">
        <Bone className="h-10 w-28 rounded-[var(--nx-radius-btn,10px)]" />
        <Bone className="h-10 w-24 rounded-[var(--nx-radius-btn,10px)]" />
      </div>
    </div>
  );
}

function CompactSkeleton() {
  return (
    <div className="space-y-2.5">
      {[0, 1, 2].map((item) => (
        <Bone key={item} className="h-12 w-full rounded-[var(--nx-radius-card,12px)]" />
      ))}
    </div>
  );
}

export function PageLoading({
  title = "Loading",
  subtitle,
  className = "",
  minHeight = "min-h-[280px]",
  showHeading = true,
  variant = "hub",
}: PageLoadingProps) {
  return (
    <div
      className={`nx-loading-enter ${minHeight} w-full px-3 py-5 sm:px-5 sm:py-6 ${className}`.trim()}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="sr-only">{subtitle ? `${title}. ${subtitle}` : title}</span>
      <div className="mx-auto w-full max-w-[1600px] space-y-4 sm:space-y-5" aria-hidden>
        {showHeading ? <StatusLine title={title} subtitle={subtitle} /> : null}
        {variant === "hub" ? <HubSkeleton /> : null}
        {variant === "list" ? <ListSkeleton /> : null}
        {variant === "form" ? <FormSkeleton /> : null}
        {variant === "compact" ? <CompactSkeleton /> : null}
      </div>
    </div>
  );
}

export function PageLoadingInline({
  title = "Loading",
  rows = 3,
}: {
  title?: string;
  rows?: number;
}) {
  return (
    <div
      className="nx-loading-enter space-y-2.5 py-4"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="sr-only">{title}</span>
      {Array.from({ length: rows }, (_, item) => (
        <Bone key={item} className="h-12 w-full rounded-[var(--nx-radius-card,12px)]" />
      ))}
    </div>
  );
}

export function SuspensePageFallback({
  title = "Loading",
  variant = "hub",
}: {
  title?: string;
  variant?: PageLoadingVariant;
}) {
  return <PageLoading title={title} minHeight="min-h-[240px]" variant={variant} />;
}
