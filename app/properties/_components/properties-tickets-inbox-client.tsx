"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Camera, Inbox, LifeBuoy, Search } from "lucide-react";
import { AppShell } from "@/app/_components/app-shell";
import { WorkspaceEmptyState } from "@/app/_components/workspace-empty-state";
import { WorkspaceHubHeader } from "@/app/_components/workspace-hub-header";
import {
  WorkspaceHubChromeShell,
  WorkspaceHubKpiBand,
} from "@/app/_components/workspace-hub-primitives";
import { PROPERTIES_PORTAL_OWNER_NAV } from "@/lib/properties-owner-nav";
import {
  WORKSPACE_BADGE_DANGER_CLASS,
  WORKSPACE_BADGE_INFO_CLASS,
  WORKSPACE_BADGE_NEUTRAL_CLASS,
  WORKSPACE_BADGE_SUCCESS_CLASS,
  WORKSPACE_BADGE_WARNING_CLASS,
  WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS,
  WORKSPACE_HUB_PAGE_CLASS,
  WORKSPACE_INPUT_CLASS,
  WORKSPACE_PANEL_CLASS,
  WORKSPACE_PANEL_PAD_CLASS,
  WORKSPACE_SKELETON_CLASS,
} from "@/lib/workspace-ui";

type TicketRow = {
  id: string;
  subject: string;
  status: string;
  statusLabel?: string;
  category: string;
  categoryLabel?: string;
  priority: string;
  priorityLabel?: string;
  propertyId: string;
  propertyName: string | null;
  unitName: string | null;
  tenantName: string | null;
  photoCount?: number;
  replyCount?: number;
  createdAt: string;
};

function statusBadge(status: string) {
  if (status === "OPEN") return WORKSPACE_BADGE_DANGER_CLASS;
  if (status === "IN_PROGRESS") return WORKSPACE_BADGE_WARNING_CLASS;
  if (status === "RESOLVED") return WORKSPACE_BADGE_SUCCESS_CLASS;
  if (status === "CLOSED") return WORKSPACE_BADGE_NEUTRAL_CLASS;
  return WORKSPACE_BADGE_INFO_CLASS;
}

function priorityBadge(priority: string) {
  if (priority === "URGENT" || priority === "HIGH") return WORKSPACE_BADGE_DANGER_CLASS;
  return WORKSPACE_BADGE_NEUTRAL_CLASS;
}

export function PropertiesTicketsInboxClient() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("OPEN_ACTIVE");

  const load = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      const statusParam =
        status === "OPEN_ACTIVE" ? "" : status === "ALL" ? "ALL" : status;
      const qs = statusParam ? `?status=${encodeURIComponent(statusParam)}` : "";
      const res = await fetch(`/api/properties/tickets${qs}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to load tickets");
      setTickets((json.tickets || []) as TicketRow[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load tickets");
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return tickets;
    return tickets.filter((t) => {
      const hay = [
        t.subject,
        t.propertyName,
        t.unitName,
        t.tenantName,
        t.categoryLabel || t.category,
        t.statusLabel || t.status,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(needle);
    });
  }, [tickets, q]);

  const openCount = tickets.filter((t) => t.status === "OPEN").length;
  const inProgressCount = tickets.filter((t) => t.status === "IN_PROGRESS").length;
  const withPhotos = tickets.filter((t) => (t.photoCount || 0) > 0).length;

  return (
    <AppShell
      role="owner"
      navItems={PROPERTIES_PORTAL_OWNER_NAV}
      activeHref="/properties/tickets"
      shellVariant="properties"
    >
      <div className="ambient-stage owner-tenant-workspace">
        <div className={WORKSPACE_HUB_PAGE_CLASS}>
          <WorkspaceHubChromeShell>
            <WorkspaceHubHeader
              kicker="Inbox"
              title="Tickets"
              subtitle="Maintenance and resident requests from your tenant site."
            />
            <WorkspaceHubKpiBand
              loading={loading}
              items={[
                {
                  key: "open",
                  icon: LifeBuoy,
                  label: "Open",
                  value: String(openCount),
                },
                {
                  key: "progress",
                  icon: Inbox,
                  label: "In progress",
                  value: String(inProgressCount),
                },
                {
                  key: "photos",
                  icon: Camera,
                  label: "With photos",
                  value: String(withPhotos),
                },
              ]}
            />
          </WorkspaceHubChromeShell>

          {error ? (
            <p className="mb-3 rounded-[12px] border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </p>
          ) : null}

          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                className={`${WORKSPACE_INPUT_CLASS} h-10 pl-9`}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search tickets…"
                aria-label="Search tickets"
              />
            </div>
            <select
              className={`${WORKSPACE_INPUT_CLASS} h-10 w-full sm:w-44`}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              aria-label="Status filter"
            >
              <option value="OPEN_ACTIVE">Needs attention</option>
              <option value="OPEN">Open only</option>
              <option value="IN_PROGRESS">In progress</option>
              <option value="RESOLVED">Resolved</option>
              <option value="CLOSED">Closed</option>
              <option value="ALL">All</option>
            </select>
          </div>

          <div className={`${WORKSPACE_PANEL_CLASS} overflow-hidden`}>
            {loading ? (
              <div className={`${WORKSPACE_PANEL_PAD_CLASS} space-y-3`}>
                <div className={`${WORKSPACE_SKELETON_CLASS} h-14`} />
                <div className={`${WORKSPACE_SKELETON_CLASS} h-14`} />
                <div className={`${WORKSPACE_SKELETON_CLASS} h-14`} />
              </div>
            ) : filtered.length === 0 ? (
              <div className={WORKSPACE_PANEL_PAD_CLASS}>
                <WorkspaceEmptyState
                  icon={Inbox}
                  title={tickets.length === 0 ? "Inbox clear" : "No matches"}
                  description={
                    tickets.length === 0
                      ? "When residents submit tickets from your tenant site, they show up here."
                      : "Try a different search or status filter."
                  }
                />
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {filtered.map((t) => (
                  <li key={t.id}>
                    <Link
                      href={`/properties/${encodeURIComponent(t.propertyId)}?tab=tickets&ticket=${encodeURIComponent(t.id)}`}
                      className="flex flex-wrap items-start justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-slate-50/80 sm:px-5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900">{t.subject}</span>
                          <span className={statusBadge(t.status)}>
                            {t.statusLabel || t.status}
                          </span>
                          <span className={priorityBadge(t.priority)}>
                            {t.priorityLabel || t.priority}
                          </span>
                        </div>
                        <p className="mt-1 text-sm text-slate-500">
                          {[t.propertyName, t.unitName, t.tenantName].filter(Boolean).join(" · ")}
                          {t.categoryLabel || t.category
                            ? ` · ${t.categoryLabel || t.category}`
                            : ""}
                          {(t.photoCount || 0) > 0
                            ? ` · ${t.photoCount} photo${t.photoCount === 1 ? "" : "s"}`
                            : ""}
                          {(t.replyCount || 0) > 0
                            ? ` · ${t.replyCount} repl${t.replyCount === 1 ? "y" : "ies"}`
                            : ""}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-400">
                          {new Date(t.createdAt).toLocaleString()}
                        </p>
                      </div>
                      <span className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}>Open</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
