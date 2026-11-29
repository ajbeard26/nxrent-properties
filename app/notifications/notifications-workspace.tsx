"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/app/_components/app-shell";
import { OwnerListPager } from "@/app/_components/owner-list-pager";
import { WorkspaceHubHeader } from "@/app/_components/workspace-hub-header";
import {
  WorkspaceHubChromeShell,
  WorkspaceHubKpiBand,
  WorkspaceHubSecondaryLink,
} from "@/app/_components/workspace-hub-primitives";
import { PROPERTIES_PORTAL_OWNER_NAV } from "@/lib/properties-owner-nav";
import { isDigestNotificationId } from "@/lib/notifications-digest-id";
import { canUseOwnerWeeklyDigest } from "@/lib/plans";
import { safeInternalNextPath } from "@/lib/safe-internal-path";
import {
  WORKSPACE_BADGE_INFO_CLASS,
  WORKSPACE_EMPTY_STATE_CLASS,
  WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS,
  WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS,
  WORKSPACE_HUB_PAGE_CLASS,
  WORKSPACE_PANEL_OVERFLOW_CLASS,
  WORKSPACE_SKELETON_CLASS,
} from "@/lib/workspace-ui";
import {
  Activity,
  AlertCircle,
  BellRing,
  BellOff,
  CalendarDays,
  CheckCheck,
  ChevronRight,
  Loader2,
  Mail,
  MessageSquare,
  Settings2,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { NotificationPreferencesPanel } from "@/app/_components/notification-preferences-panel";

function getDayLabel(isoString: string): string {
  const date = new Date(isoString);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diff = today.getTime() - d.getTime();
  const daysDiff = Math.round(diff / 86400000);

  if (daysDiff === 0) return "Today";
  if (daysDiff === 1) return "Yesterday";
  if (daysDiff <= 6) return date.toLocaleDateString(undefined, { weekday: "long" });
  if (daysDiff <= 30) return date.toLocaleDateString(undefined, { month: "long", day: "numeric" });
  return date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
}

function groupByDay(rows: Row[]): { label: string; rows: Row[] }[] {
  const groups: { label: string; rows: Row[] }[] = [];
  for (const row of rows) {
    const label = getDayLabel(row.createdAt);
    const last = groups[groups.length - 1];
    if (last && last.label === label) {
      last.rows.push(row);
    } else {
      groups.push({ label, rows: [row] });
    }
  }
  return groups;
}

type Row = {
  id: string;
  title: string;
  body: string | null;
  href: string | null;
  readAt: string | null;
  createdAt: string;
};

type CenterResponse = {
  digest: Row[];
  notifications: Row[];
  persistedTotal: number;
  persistedUnread: number;
  page: number;
  pageSize: number;
  totalPages: number;
  unreadOnly?: boolean;
  error?: string;
};

type DigestSettings = {
  enabled: boolean;
  smsEnabled: boolean;
  smsReady: boolean;
  smsPhone: string | null;
  includeInvoices: boolean;
  includeRenewals: boolean;
  includeWorkOrders: boolean;
  includeSupportTickets: boolean;
  plan: string | null;
};

type ActiveTab = "needs-attention" | "updates" | "email-digests" | "preferences";

type SelectedNotification = { row: Row; variant: "attention" | "update" };

function resolveOwnerNotificationHref(href: string | null): string | null {
  const value = safeInternalNextPath(href?.trim() || null);
  if (!value || value === "/notifications") return null;
  if (value.startsWith("/settings")) return "/properties/settings";
  return value;
}

function notificationActionLabel(href: string | null): string {
  const resolved = resolveOwnerNotificationHref(href);
  if (!resolved) return "Open";
  if (resolved.includes("/properties/settings")) return "Properties settings";
  if (resolved.includes("/properties/tickets") || resolved.includes("tab=tickets")) {
    return "Open ticket";
  }
  if (resolved.includes("/properties/")) return "View property";
  if (resolved.includes("/agreements")) return "View agreement";
  return "Open linked page";
}

function formatNotifWhen(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function NotificationDetail({
  row,
  variant,
  onClose,
  onMarkRead,
  markingId,
}: {
  row: Row;
  variant: "attention" | "update";
  onClose: () => void;
  onMarkRead: (id: string) => void;
  markingId: string | null;
}) {
  const unread = variant === "attention" || !row.readAt;
  const href = resolveOwnerNotificationHref(row.href);
  const title = row.title?.trim() || (variant === "attention" ? "Needs attention" : "Workspace update");

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
            {variant === "attention" ? "Open item" : unread ? "Unread" : "Read"}
          </p>
          <h2 className="mt-1 text-[15px] font-semibold leading-snug tracking-tight text-slate-900">{title}</h2>
          <p className="mt-1 text-xs text-slate-500">
            {variant === "attention" ? "Stays here until paid or closed" : formatNotifWhen(row.createdAt)}
          </p>
        </div>
        <button
          type="button"
          className={`${WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS} !h-11 !w-11 !p-0 lg:hidden`}
          aria-label="Close notification"
          onClick={onClose}
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        {row.body ? (
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{row.body}</p>
        ) : (
          <p className="text-sm text-slate-500">No additional details.</p>
        )}
      </div>

      <div className="flex flex-wrap gap-2 border-t border-slate-100 px-4 py-3 sm:px-5">
        {href ? (
          <Link href={href} className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}>
            {notificationActionLabel(row.href)}
          </Link>
        ) : null}
        {variant === "update" && unread && !isDigestNotificationId(row.id) ? (
          <button
            type="button"
            className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
            disabled={markingId === row.id}
            onClick={() => onMarkRead(row.id)}
          >
            {markingId === row.id ? "Marking…" : "Mark read"}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function NotificationListRow({
  row,
  variant,
  selected,
  onOpen,
}: {
  row: Row;
  variant: "attention" | "update";
  selected: boolean;
  onOpen: (row: Row, variant: "attention" | "update") => void;
}) {
  const unread = variant === "attention" || !row.readAt;
  const title = row.title?.trim() || (variant === "attention" ? "Needs attention" : "Workspace update");

  return (
    <button
      type="button"
      onClick={() => onOpen(row, variant)}
      className={`nx-notif-row flex w-full items-start gap-3 border-b border-slate-100/90 px-4 py-3.5 text-left transition last:border-b-0 sm:px-5 ${
        selected
          ? "nx-notif-row--selected"
          : variant === "attention"
            ? "hover:bg-blue-50/40"
            : unread
              ? "hover:bg-slate-50"
              : "hover:bg-slate-50/70"
      }`}
    >
      <span
        className={`mt-2 h-2 w-2 shrink-0 rounded-full ${
          variant === "attention" ? "bg-blue-500" : unread ? "bg-blue-500" : "bg-slate-200"
        }`}
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <p className={`text-[13.5px] leading-snug tracking-tight ${unread ? "font-semibold text-slate-900" : "font-medium text-slate-700"}`}>
          {title}
        </p>
        {row.body ? (
          <p className="mt-0.5 line-clamp-2 text-[12.5px] leading-relaxed text-slate-500">{row.body}</p>
        ) : null}
        {variant === "update" ? (
          <p className="mt-1 text-[11px] tabular-nums text-slate-400">{formatNotifWhen(row.createdAt)}</p>
        ) : null}
      </div>
      <ChevronRight
        className={`mt-1.5 h-4 w-4 shrink-0 ${selected ? "text-blue-500" : "text-slate-300"}`}
        aria-hidden
      />
    </button>
  );
}

function PrefChannelSwitch({
  checked,
  busy,
  ariaLabel,
  onToggle,
  disabled = false,
}: {
  checked: boolean;
  busy: boolean;
  ariaLabel: string;
  onToggle: () => void;
  disabled?: boolean;
}) {
  if (busy) {
    return <Loader2 className="h-4 w-4 shrink-0 animate-spin text-slate-400" aria-hidden />;
  }
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-disabled={disabled}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onToggle}
      className={[
        "relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors duration-200",
        disabled ? "cursor-not-allowed" : "cursor-pointer",
        "border focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-1",
        checked ? "border-blue-600 bg-blue-600" : "border-slate-200 bg-slate-200",
      ].join(" ")}
    >
      <span
        aria-hidden
        className={[
          "pointer-events-none absolute top-1 block h-4 w-4 rounded-full bg-white shadow-sm ring-1 ring-slate-900/10 transition-[left] duration-200 ease-out",
          checked ? "left-[22px]" : "left-[2px]",
        ].join(" ")}
      />
    </button>
  );
}

function DigestToggleRow({
  label,
  copy,
  checked,
  onChange,
  indent = false,
  disabled = false,
}: {
  label: string;
  copy: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  indent?: boolean;
  disabled?: boolean;
}) {
  return (
    <div
      className={`flex items-center gap-4 py-4 ${indent ? "border-t border-slate-100 pl-1" : ""} ${disabled ? "opacity-70" : ""}`}
    >
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-slate-800">{label}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{copy}</p>
      </div>
      <PrefChannelSwitch
        checked={checked}
        busy={false}
        disabled={disabled}
        ariaLabel={`${checked ? "Disable" : "Enable"} ${label}`}
        onToggle={() => onChange(!checked)}
      />
    </div>
  );
}

function EmptyPanel({ title, copy }: { title: string; copy: string }) {
  return (
    <div className={`${WORKSPACE_EMPTY_STATE_CLASS} border-0 bg-transparent py-14`}>
      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-400">
        <BellOff className="h-5 w-5" strokeWidth={1.5} aria-hidden />
      </div>
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      <p className="max-w-sm text-[13px] leading-relaxed text-slate-500">{copy}</p>
    </div>
  );
}

function LoadingPanel() {
  return (
    <div className="flex flex-col gap-2 px-4 py-5 sm:px-5" aria-hidden>
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className={`${WORKSPACE_SKELETON_CLASS} h-14`} />
      ))}
    </div>
  );
}

export default function NotificationsWorkspace() {
  // This app is NXRENT Properties — always use the Properties shell/copy.
  const propertiesShell = true;

  const [digest, setDigest] = useState<Row[]>([]);
  const [notifications, setNotifications] = useState<Row[]>([]);
  const [persistedTotal, setPersistedTotal] = useState(0);
  const [persistedUnread, setPersistedUnread] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [markAllBusy, setMarkAllBusy] = useState(false);
  const [deleteReadBusy, setDeleteReadBusy] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [selected, setSelected] = useState<SelectedNotification | null>(null);

  const [digestSettings, setDigestSettings] = useState<DigestSettings>({
    enabled: false,
    smsEnabled: false,
    smsReady: false,
    smsPhone: null,
    includeInvoices: true,
    includeRenewals: true,
    includeWorkOrders: true,
    includeSupportTickets: true,
    plan: null,
  });
  const [digestLoading, setDigestLoading] = useState(true);
  const [digestSaving, setDigestSaving] = useState(false);
  const [digestSaved, setDigestSaved] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>("needs-attention");

  useEffect(() => {
    const tab = new URLSearchParams(window.location.search).get("tab");
    if (tab === "needs-attention" || tab === "updates" || tab === "email-digests" || tab === "preferences") {
      setActiveTab(tab);
    }
  }, []);

  const fetchCenter = useCallback(async (params?: { page?: number; pageSize?: number; filter?: "all" | "unread" }) => {
    setLoading(true);
    setError("");
    try {
      const effectivePage = params?.page ?? page;
      const effectivePageSize = params?.pageSize ?? pageSize;
      const effectiveFilter = params?.filter ?? filter;
      const qs = new URLSearchParams({
        page: String(effectivePage),
        pageSize: String(effectivePageSize),
        filter: effectiveFilter,
      });
      const res = await fetch(`/api/notifications/center?${qs}`, { cache: "no-store", credentials: "include" });
      const data = (await res.json()) as CenterResponse;
      if (!res.ok) {
        setError(data.error || "Unable to load notifications");
        setDigest([]);
        setNotifications([]);
        return;
      }
      setDigest(Array.isArray(data.digest) ? data.digest : []);
      setNotifications(Array.isArray(data.notifications) ? data.notifications : []);
      setPersistedTotal(typeof data.persistedTotal === "number" ? data.persistedTotal : 0);
      setPersistedUnread(typeof data.persistedUnread === "number" ? data.persistedUnread : 0);
      const nextTotalPages = Math.max(1, typeof data.totalPages === "number" ? data.totalPages : 1);
      setTotalPages(nextTotalPages);
      setPage(Math.min(Math.max(1, effectivePage), nextTotalPages));
      setPageSize(Number(data.pageSize) || effectivePageSize);
      if (params?.filter) setFilter(params.filter);
    } finally {
      setLoading(false);
    }
  }, [filter, page, pageSize]);

  useEffect(() => {
    void fetchCenter();
  }, [fetchCenter]);

  const markOne = useCallback(
    async (id: string, opts?: { refresh?: boolean }) => {
      if (isDigestNotificationId(id)) return;
      setMarkingId(id);
      const nowIso = new Date().toISOString();
      setNotifications((prev) =>
        prev.map((row) => (row.id === id ? { ...row, readAt: row.readAt ?? nowIso } : row)),
      );
      setSelected((prev) =>
        prev && prev.row.id === id && prev.variant === "update"
          ? { ...prev, row: { ...prev.row, readAt: prev.row.readAt ?? nowIso } }
          : prev,
      );
      try {
        await fetch("/api/notifications", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ action: "mark_read", ids: [id] }),
        });
        if (opts?.refresh !== false) {
          await fetchCenter();
        } else {
          setPersistedUnread((n) => Math.max(0, n - 1));
        }
      } finally {
        setMarkingId(null);
      }
    },
    [fetchCenter],
  );

  const openNotification = useCallback(
    (row: Row, variant: "attention" | "update") => {
      setSelected({ row, variant });
      if (variant === "update" && !row.readAt && !isDigestNotificationId(row.id)) {
        void markOne(row.id, { refresh: false });
      }
    },
    [markOne],
  );

  const markAllRead = useCallback(async () => {
    setMarkAllBusy(true);
    try {
      await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action: "mark_all_read" }),
      });
      setSelected(null);
      await fetchCenter({ filter: "all", page: 1 });
    } finally {
      setMarkAllBusy(false);
    }
  }, [fetchCenter]);

  const deleteRead = useCallback(async () => {
    setDeleteReadBusy(true);
    try {
      await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action: "delete_read" }),
      });
      setSelected(null);
      await fetchCenter({ page: 1 });
    } finally {
      setDeleteReadBusy(false);
    }
  }, [fetchCenter]);

  const fetchDigestSettings = useCallback(async () => {
    setDigestLoading(true);
    try {
      const res = await fetch("/api/settings", { cache: "no-store", credentials: "include" });
      if (res.ok) {
        const data = (await res.json()) as Record<string, unknown>;
        setDigestSettings({
          enabled: Boolean(data.weeklyDigestEnabled),
          smsEnabled: Boolean(data.weeklyDigestSmsEnabled),
          smsReady: Boolean((data.ownerSmsPreferences as { enabled?: boolean; consentedAt?: string | null } | undefined)?.enabled && (data.ownerSmsPreferences as { consentedAt?: string | null } | undefined)?.consentedAt),
          smsPhone: (data.ownerSmsPreferences as { phone?: string | null } | undefined)?.phone ?? null,
          includeInvoices: (data.weeklyDigestIncludeInvoices as boolean | undefined) ?? true,
          includeRenewals: (data.weeklyDigestIncludeRenewals as boolean | undefined) ?? true,
          includeWorkOrders: (data.weeklyDigestIncludeWorkOrders as boolean | undefined) ?? true,
          includeSupportTickets: (data.weeklyDigestIncludeSupportTickets as boolean | undefined) ?? true,
          plan: (data.selectedPlan as string | undefined) ?? null,
        });
      }
    } finally {
      setDigestLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchDigestSettings();
  }, [fetchDigestSettings]);

  const saveDigestSettings = useCallback(async () => {
    setDigestSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          weeklyDigestEnabled: digestSettings.enabled,
          weeklyDigestSmsEnabled: digestSettings.smsEnabled,
          weeklyDigestIncludeInvoices: digestSettings.includeInvoices,
          weeklyDigestIncludeRenewals: digestSettings.includeRenewals,
          weeklyDigestIncludeWorkOrders: digestSettings.includeWorkOrders,
          weeklyDigestIncludeSupportTickets: digestSettings.includeSupportTickets,
        }),
      });
      if (res.ok) {
        setDigestSaved(true);
        setTimeout(() => setDigestSaved(false), 2500);
      }
    } finally {
      setDigestSaving(false);
    }
  }, [digestSettings]);

  const rangeStart = persistedTotal === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, persistedTotal);
  const canUseDigest = canUseOwnerWeeklyDigest(digestSettings.plan);

  const headerSubtitle = useMemo(() => {
    if (persistedUnread > 0 || digest.length > 0) {
      const parts: string[] = [];
      if (digest.length > 0) parts.push(`${digest.length} open ticket${digest.length === 1 ? "" : "s"}`);
      if (persistedUnread > 0) parts.push(`${persistedUnread} unread`);
      return parts.join(" · ");
    }
    return "Property tickets, security alerts, digests, and delivery preferences.";
  }, [digest.length, persistedUnread]);

  type TabDef = { id: ActiveTab; label: string; icon: LucideIcon; badge?: number };
  const tabs: TabDef[] = [
    {
      id: "needs-attention",
      label: "Needs attention",
      icon: AlertCircle,
      badge: digest.length > 0 ? digest.length : undefined,
    },
    {
      id: "updates",
      label: "Updates",
      icon: Activity,
      badge: persistedUnread > 0 ? persistedUnread : undefined,
    },
    { id: "email-digests", label: "Weekly digest", icon: CalendarDays },
    { id: "preferences", label: "Preferences", icon: SlidersHorizontal },
  ];

  const digestOn = !digestLoading && (digestSettings.enabled || digestSettings.smsEnabled);

  return (
    <AppShell
      role="owner"
      title={undefined}
      subtitle={undefined}
      navItems={PROPERTIES_PORTAL_OWNER_NAV}
      activeHref="/notifications"
      shellVariant="properties"
    >
      <div className="ambient-stage owner-tenant-workspace owner-tenants-stage owner-tenant-workspace--directory-bleed owner-tenant-workspace--notifications-page nx-notifications-page">
        <div className={`${WORKSPACE_HUB_PAGE_CLASS} notifications-page-root !max-w-[94rem]`}>
          <WorkspaceHubChromeShell className="notifications-hub-chrome">
            <WorkspaceHubHeader
              title="Notifications"
              subtitle={headerSubtitle}
              actions={
                <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                  <WorkspaceHubSecondaryLink
                    href={propertiesShell ? "/properties/tickets" : "/messages"}
                  >
                    <MessageSquare size={14} aria-hidden />
                    {propertiesShell ? "Tickets" : "Inbox"}
                  </WorkspaceHubSecondaryLink>
                  <WorkspaceHubSecondaryLink
                    href={
                      propertiesShell
                        ? "/properties/settings"
                        : "/settings?tab=account&section=security"
                    }
                  >
                    <Settings2 size={14} aria-hidden />
                    Settings
                  </WorkspaceHubSecondaryLink>
                </div>
              }
            />

            <nav className="nx-workspace-hub-sections notifications-hub-sections" aria-label="Notification sections">
              {tabs.map((tab) => {
                const TabIcon = tab.icon;
                const selectedTab = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    className={`nx-workspace-hub-section${selectedTab ? " is-active" : ""}`}
                    aria-current={selectedTab ? "true" : undefined}
                    onClick={() => {
                      setSelected(null);
                      setActiveTab(tab.id);
                    }}
                  >
                    <TabIcon className="nx-workspace-hub-section__icon" strokeWidth={1.8} aria-hidden />
                    <span>{tab.label}</span>
                    {tab.badge ? <span className={WORKSPACE_BADGE_INFO_CLASS}>{tab.badge}</span> : null}
                  </button>
                );
              })}
            </nav>

            <WorkspaceHubKpiBand
              loading={loading && digest.length === 0 && persistedTotal === 0}
              label="Notifications summary"
              className="notifications-hub-kpi-band"
              chips={
                digest.length > 0
                  ? [
                      {
                        key: "attention",
                        label: "Needs attention",
                        count: digest.length,
                        tone: "sky",
                        icon: AlertCircle,
                        onClick: () => {
                          setSelected(null);
                          setActiveTab("needs-attention");
                        },
                      },
                    ]
                  : undefined
              }
              items={[
                {
                  key: "attention",
                  icon: AlertCircle,
                  label: "Needs attention",
                  value: String(digest.length),
                  sub: propertiesShell ? "Open property tickets" : "Live workspace items",
                  accent: digest.length > 0 ? "sky" : "slate",
                },
                {
                  key: "unread",
                  icon: BellRing,
                  label: "Unread updates",
                  value: String(persistedUnread),
                  sub: `${persistedTotal} saved total`,
                  accent: persistedUnread > 0 ? "amber" : "slate",
                },
                {
                  key: "digest",
                  icon: Mail,
                  label: "Weekly digest",
                  value: digestLoading ? "…" : digestOn ? "On" : "Off",
                  sub: "Email and mobile delivery",
                  accent: digestOn ? "emerald" : "slate",
                },
              ]}
            />
          </WorkspaceHubChromeShell>

          {activeTab === "updates" ? (
            <div className="notifications-hub-toolbar flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-1 rounded-[var(--nx-radius-btn,10px)] border border-slate-200/90 bg-white p-1 shadow-sm">
                {(["all", "unread"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => {
                      setSelected(null);
                      void fetchCenter({ page: 1, filter: f });
                    }}
                    className={`h-8 rounded-lg px-3 text-xs font-semibold transition ${
                      filter === f
                        ? "bg-blue-50 text-blue-800"
                        : "text-slate-500 hover:bg-slate-50 hover:text-slate-800"
                    }`}
                  >
                    {f === "all" ? "All" : "Unread"}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                  disabled={markAllBusy || persistedUnread === 0}
                  onClick={() => void markAllRead()}
                >
                  <CheckCheck className="h-3.5 w-3.5" aria-hidden />
                  {markAllBusy ? "Marking…" : "Mark all read"}
                </button>
                <button
                  type="button"
                  className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                  disabled={deleteReadBusy || persistedTotal === 0}
                  onClick={() => void deleteRead()}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  {deleteReadBusy ? "Clearing…" : "Clear read"}
                </button>
              </div>
            </div>
          ) : null}

          {error ? (
            <div className="flex items-center gap-3 rounded-[var(--nx-radius-card,12px)] border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
              {error}
            </div>
          ) : null}

          {activeTab === "needs-attention" ? (
            <section className={WORKSPACE_PANEL_OVERFLOW_CLASS} aria-label="Items needing attention">
              {loading && digest.length === 0 ? (
                <LoadingPanel />
              ) : digest.length === 0 ? (
                <EmptyPanel
                  title="You're all caught up"
                  copy={
                    propertiesShell
                      ? "Open property tickets stay here until they’re resolved or closed."
                      : "Open invoices, maintenance, and support tickets appear here until paid or closed."
                  }
                />
              ) : (
                <>
                <div
                  className={
                    selected?.variant === "attention"
                      ? "grid lg:grid-cols-[minmax(0,1fr)_minmax(320px,26rem)]"
                      : "grid"
                  }
                >
                  <div className="min-w-0 border-b border-slate-100 lg:border-b-0 lg:border-r">
                    {digest.map((row) => (
                      <NotificationListRow
                        key={row.id}
                        row={row}
                        variant="attention"
                        selected={selected?.row.id === row.id && selected.variant === "attention"}
                        onOpen={openNotification}
                      />
                    ))}
                  </div>
                  {selected?.variant === "attention" ? (
                    <div className="hidden min-h-[12rem] bg-slate-50/50 lg:block">
                      <NotificationDetail
                        row={selected.row}
                        variant="attention"
                        onClose={() => setSelected(null)}
                        onMarkRead={(id) => void markOne(id)}
                        markingId={markingId}
                      />
                    </div>
                  ) : null}
                </div>
                {selected?.variant === "attention" ? (
                  <div className="border-t border-slate-100 bg-slate-50/40 lg:hidden">
                    <NotificationDetail
                      row={selected.row}
                      variant="attention"
                      onClose={() => setSelected(null)}
                      onMarkRead={(id) => void markOne(id)}
                      markingId={markingId}
                    />
                  </div>
                ) : null}
                </>
              )}
            </section>
          ) : null}

          {activeTab === "updates" ? (
            <section className={WORKSPACE_PANEL_OVERFLOW_CLASS} aria-label="Saved updates">
              {loading && notifications.length === 0 && persistedTotal === 0 ? (
                <LoadingPanel />
              ) : notifications.length === 0 && persistedTotal === 0 ? (
                <EmptyPanel
                  title="No saved alerts yet"
                  copy={
                    propertiesShell
                      ? "Security alerts, ticket updates, and other Properties activity show up here."
                      : "Payment confirmations, lease events, and other workspace activity show up here."
                  }
                />
              ) : (
                <>
                  <div
                    className={
                      selected?.variant === "update"
                        ? "grid lg:grid-cols-[minmax(0,1fr)_minmax(320px,26rem)]"
                        : "grid"
                    }
                  >
                    <div className="min-w-0 border-b border-slate-100 lg:border-b-0 lg:border-r">
                      {groupByDay(notifications).map((group) => (
                        <div key={group.label}>
                          <div className="flex items-center gap-3 bg-slate-50/90 px-4 py-1.5 sm:px-5">
                            <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">
                              {group.label}
                            </span>
                            <div className="flex-1 border-t border-slate-200/80" />
                            {group.rows.some((r) => !r.readAt) ? (
                              <span className="text-[10px] font-semibold text-slate-600">
                                {group.rows.filter((r) => !r.readAt).length} unread
                              </span>
                            ) : null}
                          </div>
                          {group.rows.map((row) => (
                            <NotificationListRow
                              key={row.id}
                              row={row}
                              variant="update"
                              selected={selected?.row.id === row.id && selected.variant === "update"}
                              onOpen={openNotification}
                            />
                          ))}
                        </div>
                      ))}
                    </div>
                    {selected?.variant === "update" ? (
                      <div className="hidden min-h-[14rem] bg-slate-50/50 lg:block">
                        <NotificationDetail
                          row={selected.row}
                          variant="update"
                          onClose={() => setSelected(null)}
                          onMarkRead={(id) => void markOne(id)}
                          markingId={markingId}
                        />
                      </div>
                    ) : null}
                  </div>

                  {selected?.variant === "update" ? (
                    <div className="border-t border-slate-100 bg-slate-50/50 lg:hidden">
                      <NotificationDetail
                        row={selected.row}
                        variant="update"
                        onClose={() => setSelected(null)}
                        onMarkRead={(id) => void markOne(id)}
                        markingId={markingId}
                      />
                    </div>
                  ) : null}

                  {persistedTotal > pageSize ? (
                    <div className="border-t border-slate-100 px-4 py-3 sm:px-5">
                      <OwnerListPager
                        page={page}
                        setPage={(value) => {
                          const next = typeof value === "function" ? value(page) : value;
                          setSelected(null);
                          void fetchCenter({ page: next });
                        }}
                        pageSize={pageSize}
                        setPageSize={(ps) => {
                          setSelected(null);
                          void fetchCenter({ page: 1, pageSize: ps });
                        }}
                        totalCount={persistedTotal}
                        totalPages={totalPages}
                        rangeStart={rangeStart}
                        rangeEnd={rangeEnd}
                        minVisible={1}
                        hidePageSize
                        compact
                        idPrefix="nx-notif-center"
                      />
                    </div>
                  ) : null}
                </>
              )}
            </section>
          ) : null}

          {activeTab === "email-digests" ? (
            <section className={WORKSPACE_PANEL_OVERFLOW_CLASS} aria-label="Weekly digest delivery settings">
              {digestLoading ? (
                <LoadingPanel />
              ) : !canUseDigest ? (
                <div className={`${WORKSPACE_EMPTY_STATE_CLASS} border-0 bg-transparent py-14`}>
                  <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                    <Mail className="h-5 w-5" strokeWidth={1.75} aria-hidden />
                  </div>
                  <p className="text-sm font-semibold text-slate-800">Growth+ plan required</p>
                  <p className="max-w-sm text-[13px] leading-relaxed text-slate-500">
                    Upgrade to enable a weekly portfolio summary by email or text.
                  </p>
                </div>
              ) : (
                <div className="px-5 py-5 sm:px-6">
                  <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">Delivery</p>
                  <h2 className="mb-4 text-[14px] font-semibold tracking-tight text-slate-900">Weekly digest</h2>
                  <div className="mb-4 grid gap-3 sm:grid-cols-2">
                    <div className="rounded-[var(--nx-radius-card,12px)] border border-slate-200/90 bg-slate-50/50 px-4">
                      <DigestToggleRow
                        label="Email digest"
                        copy="A complete weekly summary sent to your owner email."
                        checked={digestSettings.enabled}
                        onChange={(v) => setDigestSettings((s) => ({ ...s, enabled: v }))}
                      />
                    </div>
                    <div className="rounded-[var(--nx-radius-card,12px)] border border-slate-200/90 bg-slate-50/50 px-4">
                      <DigestToggleRow
                        label="Owner mobile digest"
                        disabled={!digestSettings.smsReady}
                        copy={
                          digestSettings.smsReady
                            ? `A short weekly text to ${digestSettings.smsPhone ?? "your mobile"}. Overnight sends wait until morning.`
                            : propertiesShell
                              ? "Turn on owner text alerts under Settings, then save. This switch stays off until that number is opted in."
                              : "Turn on owner text alerts under Settings → Workspace, then save. This switch stays off until that number is opted in."
                        }
                        checked={digestSettings.smsReady && digestSettings.smsEnabled}
                        onChange={(v) => setDigestSettings((s) => ({ ...s, smsEnabled: v }))}
                      />
                    </div>
                  </div>
                  {digestSettings.enabled || digestSettings.smsEnabled ? (
                    <div className="mb-2 rounded-[var(--nx-radius-card,12px)] border border-slate-200/90 bg-white px-4">
                      {propertiesShell ? (
                        <>
                          <DigestToggleRow
                            indent
                            label="Lease renewals"
                            copy="Residential leases ending in the next 7 days."
                            checked={digestSettings.includeRenewals}
                            onChange={(v) => setDigestSettings((s) => ({ ...s, includeRenewals: v }))}
                          />
                          <DigestToggleRow
                            indent
                            label="Property tickets"
                            copy="Open and in-progress resident tickets."
                            checked={digestSettings.includeSupportTickets}
                            onChange={(v) =>
                              setDigestSettings((s) => ({ ...s, includeSupportTickets: v }))
                            }
                          />
                        </>
                      ) : (
                        <>
                          <DigestToggleRow
                            indent
                            label="Collections"
                            copy="Open and overdue invoice counts."
                            checked={digestSettings.includeInvoices}
                            onChange={(v) => setDigestSettings((s) => ({ ...s, includeInvoices: v }))}
                          />
                          <DigestToggleRow
                            indent
                            label="Lease renewals"
                            copy="Leases ending in the next 7 days."
                            checked={digestSettings.includeRenewals}
                            onChange={(v) => setDigestSettings((s) => ({ ...s, includeRenewals: v }))}
                          />
                          <DigestToggleRow
                            indent
                            label="Maintenance"
                            copy="Open work order counts."
                            checked={digestSettings.includeWorkOrders}
                            onChange={(v) => setDigestSettings((s) => ({ ...s, includeWorkOrders: v }))}
                          />
                          <DigestToggleRow
                            indent
                            label="Support tickets"
                            copy="Owner tickets that are open or in progress."
                            checked={digestSettings.includeSupportTickets}
                            onChange={(v) =>
                              setDigestSettings((s) => ({ ...s, includeSupportTickets: v }))
                            }
                          />
                        </>
                      )}
                    </div>
                  ) : null}
                  <div className="mt-4 flex items-center gap-3">
                    <button
                      type="button"
                      className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                      disabled={digestSaving}
                      onClick={() => void saveDigestSettings()}
                    >
                      {digestSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                      {digestSaving ? "Saving…" : "Save digest settings"}
                    </button>
                    {digestSaved ? <span className="text-sm font-medium text-emerald-600">Saved</span> : null}
                  </div>
                </div>
              )}
            </section>
          ) : null}

          {activeTab === "preferences" ? (
            <section className={WORKSPACE_PANEL_OVERFLOW_CLASS} aria-label="Notification preferences">
              <NotificationPreferencesPanel showCategoryHeaders />
            </section>
          ) : null}
        </div>
      </div>
    </AppShell>
  );
}
