/** Shared class names for owner workspace surfaces (import in client + server components).
 * Canonical stack: ambient-stage → WORKSPACE_HUB_PAGE_CLASS → WorkspaceHubChromeShell → WorkspaceHubHeader → WORKSPACE_PANEL_*.
 * Accent: blue primary (#2563eb) — black / blue / gray system.
 */

export const WORKSPACE_PANEL_CLASS =
  "nx-workspace-panel rounded-[var(--nx-radius-card,12px)] border border-slate-200/80 bg-white shadow-[var(--nx-card-shadow)]";

/** Standard padded workspace card (settings sections, forms). */
export const WORKSPACE_PANEL_PAD_CLASS = `${WORKSPACE_PANEL_CLASS} p-6`;

/** List/table shell — clip inner overflow. */
export const WORKSPACE_PANEL_OVERFLOW_CLASS = `${WORKSPACE_PANEL_CLASS} overflow-hidden`;

/** Empty-state / onboarding block inside workspace pages. */
export const WORKSPACE_PANEL_EMPTY_CLASS = `${WORKSPACE_PANEL_CLASS} px-6 py-6 sm:px-10 sm:py-10`;

/** Dashed placeholder / upgrade hint card. */
export const WORKSPACE_PANEL_DASHED_CLASS =
  "nx-workspace-panel rounded-[var(--nx-radius-card,12px)] border border-dashed border-slate-200/90 bg-slate-50/80 p-5 shadow-none";

export const WORKSPACE_HUB_CLASS = "nx-workspace-hub";

export const WORKSPACE_HUB_TITLE_CLASS = "nx-workspace-hub__title";

export const WORKSPACE_HUB_SUBTITLE_CLASS = "nx-workspace-hub__subtitle";

export const WORKSPACE_KPI_GRID_2_CLASS = "nx-workspace-kpi-grid nx-workspace-kpi-grid--2";

export const WORKSPACE_KPI_GRID_3_CLASS = "nx-workspace-kpi-grid nx-workspace-kpi-grid--3";

export const WORKSPACE_KPI_GRID_4_CLASS = "nx-workspace-kpi-grid nx-workspace-kpi-grid--4";

export const WORKSPACE_KPI_GRID_5_CLASS = "nx-workspace-kpi-grid nx-workspace-kpi-grid--5";

/** Standard owner hub page shell (renters, milestones, contracts, renewals). */
export const WORKSPACE_HUB_PAGE_CLASS =
  "tenants-full-workspace nx-workspace-page-root mx-auto w-full max-w-[1600px] min-w-0 px-3 pb-10 pt-0 sm:px-5 lg:px-8";

/** Vertical rhythm inside hub chrome (header + KPI strip). */
export const WORKSPACE_HUB_CHROME_CLASS = "nx-workspace-hub-chrome w-full min-w-0 space-y-3 sm:space-y-4";

const BTN_FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-2";

/** Blue primary — matches portal accent (#2563eb). */
export const WORKSPACE_HUB_BTN_PRIMARY_CLASS =
  `inline-flex h-11 w-full items-center justify-center gap-2 rounded-[var(--nx-radius-btn,10px)] bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 active:bg-blue-800 disabled:pointer-events-none disabled:opacity-50 sm:w-auto ${BTN_FOCUS}`;

export const WORKSPACE_HUB_BTN_SECONDARY_CLASS =
  `inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-[var(--nx-radius-btn,10px)] border border-slate-200/90 bg-white px-4 text-sm font-semibold text-slate-600 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 sm:w-auto ${BTN_FOCUS}`;

/** Compact hub primary (inline in tables, forms). */
export const WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS =
  `inline-flex h-9 items-center justify-center gap-1.5 rounded-[var(--nx-radius-btn,10px)] bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 active:bg-blue-800 disabled:pointer-events-none disabled:opacity-50 ${BTN_FOCUS}`;

export const WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS =
  `inline-flex h-9 items-center justify-center gap-1.5 rounded-[var(--nx-radius-btn,10px)] border border-slate-200/90 bg-white px-4 text-sm font-semibold text-slate-600 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-50 ${BTN_FOCUS}`;

export const WORKSPACE_HUB_BTN_DANGER_COMPACT_CLASS =
  `inline-flex h-9 items-center justify-center gap-1.5 rounded-[var(--nx-radius-btn,10px)] border border-rose-200 bg-white px-4 text-sm font-semibold text-rose-700 shadow-sm transition hover:bg-rose-50 disabled:pointer-events-none disabled:opacity-50 ${BTN_FOCUS}`;

export const WORKSPACE_HUB_BTN_GHOST_CLASS =
  `inline-flex h-9 items-center justify-center gap-1.5 rounded-[var(--nx-radius-btn,10px)] px-3 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 disabled:pointer-events-none disabled:opacity-50 ${BTN_FOCUS}`;

export const WORKSPACE_HUB_BTN_DANGER_CLASS =
  `inline-flex h-11 w-full items-center justify-center gap-2 rounded-[var(--nx-radius-btn,10px)] bg-rose-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-rose-700 active:bg-rose-800 disabled:pointer-events-none disabled:opacity-50 sm:w-auto ${BTN_FOCUS}`;

export const WORKSPACE_INPUT_CLASS =
  `h-10 w-full rounded-[var(--nx-radius-btn,10px)] border border-slate-200/90 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-blue-500/50 focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 ${BTN_FOCUS}`;

export const WORKSPACE_LINK_CLASS =
  "font-semibold text-blue-600 transition hover:text-blue-800 focus-visible:outline-none focus-visible:underline";

export const WORKSPACE_INBOX_GRID_CLASS = "nx-inbox-layout-grid";

/** Status pills — semantic colors aligned to --nx-success/warning/danger. */
export const WORKSPACE_BADGE_NEUTRAL_CLASS =
  "inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600";

export const WORKSPACE_BADGE_SUCCESS_CLASS =
  "inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800";

export const WORKSPACE_BADGE_WARNING_CLASS =
  "inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800";

export const WORKSPACE_BADGE_DANGER_CLASS =
  "inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-800";

export const WORKSPACE_BADGE_INFO_CLASS =
  "inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-800";

export const WORKSPACE_SKELETON_CLASS =
  "nx-skeleton rounded-[var(--nx-radius-card,12px)]";

export const WORKSPACE_EMPTY_STATE_CLASS =
  "flex flex-col items-center justify-center gap-2 rounded-[var(--nx-radius-card,12px)] border border-dashed border-slate-200 bg-slate-50/60 px-6 py-10 text-center";
