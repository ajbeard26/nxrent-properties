"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  Archive,
  Copy,
  Download,
  Eye,
  FileText,
  History,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Send,
  XCircle,
} from "lucide-react";
import { OwnerListPager } from "@/app/_components/owner-list-pager";
import { AGREEMENT_KPI_META, type AgreementKpiKey } from "@/lib/agreements/status";
import {
  WORKSPACE_HUB_BTN_PRIMARY_CLASS,
  WORKSPACE_HUB_BTN_SECONDARY_CLASS,
  WORKSPACE_PANEL_CLASS,
  WORKSPACE_PANEL_EMPTY_CLASS,
} from "@/lib/workspace-ui";

const ghostBtnClass =
  "inline-flex h-10 items-center justify-center gap-1.5 rounded-[var(--nx-radius-btn,10px)] border border-slate-200 bg-white px-3 text-[13px] font-semibold text-slate-600 shadow-sm transition hover:bg-slate-50";

type AgreementRow = {
  id: string;
  title: string;
  salonName: string;
  renterName: string | null;
  renterEmail: string | null;
  agreementType: string;
  agreementTypeLabel: string;
  status: string;
  statusLabel: string;
  createdAt: string;
  expiresAt: string | null;
  lastActivityAt: string;
  actions: {
    preview: boolean;
    editDraft: boolean;
    duplicate: boolean;
    sendForSignature: boolean;
    downloadPdf: boolean;
    viewHistory: boolean;
    cancelPending: boolean;
    archive: boolean;
  };
};

type AgreementsPayload = {
  salonName: string;
  kpis: Record<AgreementKpiKey, number>;
  usage: {
    sentThisPeriod: number;
    monthlyLimit: number;
    remaining: number;
    yearMonth: string;
    signPlusActive: boolean;
    signPlusPriceCents?: number;
    signPlusExtraMonthlySends?: number;
  };
  analytics?: {
    windowDays: number;
    sentLast30: number;
    completedLast30: number;
    declinedLast30: number;
    completionRate: number | null;
    avgDaysToComplete: number | null;
  };
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  documents: AgreementRow[];
  error?: string;
  code?: string;
};

function formatWhen(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function statusTone(status: string) {
  switch (status) {
    case "DRAFT":
      return "bg-slate-100 text-slate-700 border-slate-200";
    case "AWAITING":
    case "PARTIAL":
      return "bg-blue-50 text-blue-600 border-blue-200";
    case "COMPLETED":
      return "bg-emerald-50 text-emerald-800 border-emerald-200";
    case "DECLINED":
    case "CANCELED":
    case "EXPIRED":
      return "bg-rose-50 text-rose-800 border-rose-200";
    default:
      return "bg-slate-100 text-slate-700 border-slate-200";
  }
}

export function AgreementsDashboard({ hideSignPlus = false }: { hideSignPlus?: boolean }) {
  const router = useRouter();
  const [data, setData] = useState<AgreementsPayload | null>(null);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("ALL");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sort, setSort] = useState("activity");
  const [actionMsg, setActionMsg] = useState("");
  const [signPlusBusy, setSignPlusBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        sort,
        direction: "desc",
        status,
      });
      if (q.trim()) params.set("q", q.trim());
      const res = await fetch(`/api/agreements?${params.toString()}`, { cache: "no-store", credentials: "include" });
      const json = (await res.json()) as AgreementsPayload;
      if (!res.ok) {
        setData(null);
        setError({ message: json.error || "Could not load agreements.", code: json.code });
        return;
      }
      setData(json);
    } catch {
      setData(null);
      setError({ message: "Could not load agreements." });
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, q, sort, status]);

  useEffect(() => {
    void load();
  }, [load]);

  function flash(msg: string) {
    setActionMsg(msg);
    window.setTimeout(() => setActionMsg(""), 3600);
  }

  async function onDuplicate(id: string) {
    try {
      const res = await fetch(`/api/agreements/documents/${encodeURIComponent(id)}/duplicate`, {
        method: "POST",
        credentials: "include",
      });
      const json = (await res.json()) as { error?: string; documentId?: string };
      if (!res.ok) throw new Error(json.error || "Duplicate failed.");
      flash("Draft duplicated.");
      if (json.documentId) router.push(`/agreements/${json.documentId}`);
      else void load();
    } catch (e) {
      flash(e instanceof Error ? e.message : "Duplicate failed.");
    }
  }

  async function onCancel(id: string) {
    if (!window.confirm("Cancel this pending agreement?")) return;
    try {
      const res = await fetch(`/api/agreements/documents/${encodeURIComponent(id)}/cancel`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Cancel failed.");
      flash("Agreement canceled.");
      void load();
    } catch (e) {
      flash(e instanceof Error ? e.message : "Cancel failed.");
    }
  }

  async function onArchive(id: string) {
    if (!window.confirm("Archive this agreement?")) return;
    try {
      const res = await fetch(`/api/agreements/documents/${encodeURIComponent(id)}/archive`, {
        method: "POST",
        credentials: "include",
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Archive failed.");
      flash("Archived.");
      void load();
    } catch (e) {
      flash(e instanceof Error ? e.message : "Archive failed.");
    }
  }

  async function onRemind(id: string) {
    try {
      const res = await fetch(`/api/agreements/documents/${encodeURIComponent(id)}/remind`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const json = (await res.json()) as { error?: string; delivered?: number; attempted?: number };
      if (!res.ok) throw new Error(json.error || "Remind failed.");
      flash(`Reminder sent (${json.delivered ?? 0}/${json.attempted ?? 0} delivered).`);
      void load();
    } catch (e) {
      flash(e instanceof Error ? e.message : "Remind failed.");
    }
  }

  async function onSignPlus() {
    setSignPlusBusy(true);
    try {
      const res = await fetch("/api/billing/sign-plus/checkout", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ returnTo: "/agreements" }),
      });
      const json = (await res.json()) as { error?: string; url?: string };
      if (!res.ok || !json.url) throw new Error(json.error || "Could not start Sign+ checkout.");
      window.location.href = json.url;
    } catch (e) {
      flash(e instanceof Error ? e.message : "Sign+ checkout failed.");
      setSignPlusBusy(false);
    }
  }

  if (error?.code === "FEATURE_DISABLED") {
    return (
      <div className={`${WORKSPACE_PANEL_CLASS} p-6`}>
        <p className="text-sm font-semibold text-slate-900">Rolling out soon</p>
        <p className="mt-1 max-w-xl text-sm text-slate-500">
          Documents & Agreements is installed but not enabled on this host yet. An NXRENT admin can turn on{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[12px]">platform.agreements.enabled</code>{" "}
          (or set <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[12px]">NXRENT_AGREEMENTS_ENABLED=true</code>
          ).
        </p>
        <p className="mt-3 text-sm text-slate-500">
          Meanwhile, use{" "}
          <Link href="/documents" className="font-semibold text-blue-700 hover:underline">
            Documents → Vault
          </Link>{" "}
          for file storage. Portal-acked leases for existing renters remain available on each renter profile.
        </p>
      </div>
    );
  }

  if (error?.code === "PLAN_REQUIRED") {
    return (
      <div className={`${WORKSPACE_PANEL_CLASS} p-6`}>
        <p className="text-sm font-semibold text-slate-900">Upgrade required</p>
        <p className="mt-1 text-sm text-slate-500">
          Documents & Agreements is included on Growth and Scale.
        </p>
        <Link href="/settings?tab=billing" className={`${WORKSPACE_HUB_BTN_PRIMARY_CLASS} mt-4 inline-flex`}>
          View plans
        </Link>
      </div>
    );
  }

  const kpis = data?.kpis;
  const rangeStart = !data || data.total === 0 ? 0 : (data.page - 1) * data.pageSize + 1;
  const rangeEnd = !data || data.total === 0 ? 0 : Math.min(data.page * data.pageSize, data.total);

  return (
    <div className="space-y-4">
      {actionMsg ? (
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-[13px] text-blue-900">{actionMsg}</div>
      ) : null}

      {error && !error.code ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error.message}</div>
      ) : null}

      <section className={`${WORKSPACE_PANEL_CLASS} p-3`}>
        <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {AGREEMENT_KPI_META.slice(0, 5).map((kpi) => {
          const active = (kpi.status && status === kpi.status) || (kpi.key === "total" && status === "ALL");
          return (
            <button
              key={kpi.key}
              type="button"
              onClick={() => {
                setPage(1);
                if (kpi.status) setStatus(kpi.status);
                else if (kpi.key === "total") setStatus("ALL");
                else if (kpi.key === "expiring") {
                  setStatus("AWAITING");
                }
              }}
              className={`rounded-xl border px-3 py-3 text-left transition ${
                active
                  ? "border-blue-300 bg-blue-50 shadow-sm"
                  : "border-slate-200 bg-white hover:border-slate-300"
              }`}
            >
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-400">{kpi.label}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
                {loading && !kpis ? "—" : String(kpis?.[kpi.key] ?? 0)}
              </p>
            </button>
          );
        })}
        </div>
        <div className="mt-2 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
          {AGREEMENT_KPI_META.slice(5).map((kpi) => (
            <button
              key={kpi.key}
              type="button"
              onClick={() => {
                setPage(1);
                if (kpi.status) setStatus(kpi.status);
                else if (kpi.key === "expiring") setStatus("AWAITING");
              }}
              className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-800"
            >
              {kpi.label}
              <span className="tabular-nums text-slate-900">{loading && !kpis ? "—" : String(kpis?.[kpi.key] ?? 0)}</span>
            </button>
          ))}
        </div>
      </section>

      {data?.usage ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-[13px]">
          <p className="text-slate-600">
            Signature requests this period ({data.usage.yearMonth}):{" "}
            <span className="font-semibold text-slate-900">
              {data.usage.sentThisPeriod} / {data.usage.monthlyLimit}
            </span>
            {data.usage.signPlusActive ? (
              <span className="ml-2 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-800">
                Sign+
              </span>
            ) : null}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-slate-500">{data.usage.remaining} remaining</p>
            {!hideSignPlus && !data.usage.signPlusActive && data.usage.remaining <= 5 ? (
              <button
                type="button"
                disabled={signPlusBusy}
                onClick={() => void onSignPlus()}
                className={WORKSPACE_HUB_BTN_SECONDARY_CLASS}
              >
                {signPlusBusy
                  ? "Opening…"
                  : `Add Sign+ (+${data.usage.signPlusExtraMonthlySends ?? 50} · $${(
                      (data.usage.signPlusPriceCents ?? 999) / 100
                    ).toFixed(2)}/mo)`}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {data?.analytics ? (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: "Sent (30d)", value: String(data.analytics.sentLast30) },
            { label: "Completed (30d)", value: String(data.analytics.completedLast30) },
            {
              label: "Completion rate",
              value:
                data.analytics.completionRate == null ? "—" : `${data.analytics.completionRate}%`,
            },
            {
              label: "Avg days to complete",
              value:
                data.analytics.avgDaysToComplete == null
                  ? "—"
                  : String(data.analytics.avgDaysToComplete),
            },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-xl border border-slate-200 bg-white px-3 py-3"
            >
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-400">
                {item.label}
              </p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{item.value}</p>
            </div>
          ))}
        </div>
      ) : null}

      <section className={`${WORKSPACE_PANEL_CLASS} overflow-hidden`}>
        <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Search title, renter, type…"
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-[13px] outline-none focus:border-blue-500 focus:bg-white"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-[13px]"
            >
              <option value="ALL">All open statuses</option>
              <option value="DRAFT">Draft</option>
              <option value="AWAITING">Awaiting</option>
              <option value="PARTIAL">Partial</option>
              <option value="COMPLETED">Completed</option>
              <option value="DECLINED">Declined</option>
              <option value="CANCELED">Canceled</option>
              <option value="EXPIRED">Expired</option>
              <option value="ARCHIVED">Archived</option>
            </select>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-[13px]"
            >
              <option value="activity">Last activity</option>
              <option value="created">Created</option>
              <option value="expires">Expiration</option>
              <option value="title">Title</option>
            </select>
            <button type="button" className={ghostBtnClass} onClick={() => void load()} title="Refresh">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
            <a
              href="/api/agreements/audit-export?format=csv&days=90"
              className={WORKSPACE_HUB_BTN_SECONDARY_CLASS}
              title="Export audit CSV (90 days)"
            >
              <Download className="h-3.5 w-3.5" />
              Audit CSV
            </a>
          </div>
        </div>

        {loading && !data ? (
          <div className="flex items-center gap-2 px-5 py-14 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </div>
        ) : !data?.documents.length ? (
          <div className={WORKSPACE_PANEL_EMPTY_CLASS}>
            <FileText className="mx-auto h-8 w-8 text-slate-300" strokeWidth={1.5} />
            <p className="mt-3 text-sm font-semibold text-slate-800">No agreements yet</p>
            <p className="mx-auto mt-1 max-w-md text-[13px] text-slate-500">
              Start from an NXRENT starter or your custom template, then send for e-signature.
            </p>
            <p className="mt-2 text-[12px] text-slate-400">
              Not legal advice — generated templates are starters only.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Link href="/agreements/new" className={WORKSPACE_HUB_BTN_PRIMARY_CLASS}>
                Start an agreement
              </Link>
              <Link href="/agreements/templates" className={WORKSPACE_HUB_BTN_SECONDARY_CLASS}>
                Browse templates
              </Link>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/80 text-[11px] font-bold uppercase tracking-[0.06em] text-slate-400">
                  <th className="px-4 py-2.5">Document</th>
                  <th className="px-3 py-2.5">Renter</th>
                  <th className="px-3 py-2.5">Type</th>
                  <th className="px-3 py-2.5">Created</th>
                  <th className="px-3 py-2.5">Expires</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Activity</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.documents.map((doc) => (
                  <tr key={doc.id} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-3">
                      <p className="text-[13px] font-semibold text-slate-900">{doc.title}</p>
                      <p className="text-[11px] text-slate-400">{doc.salonName}</p>
                    </td>
                    <td className="px-3 py-3">
                      <p className="text-[13px] text-slate-800">{doc.renterName || "—"}</p>
                      {doc.renterEmail ? <p className="text-[11px] text-slate-400">{doc.renterEmail}</p> : null}
                    </td>
                    <td className="px-3 py-3 text-[12px] text-slate-600">{doc.agreementTypeLabel}</td>
                    <td className="px-3 py-3 text-[12px] text-slate-600">{formatWhen(doc.createdAt)}</td>
                    <td className="px-3 py-3 text-[12px] text-slate-600">{formatWhen(doc.expiresAt)}</td>
                    <td className="px-3 py-3">
                      <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusTone(doc.status)}`}>
                        {doc.statusLabel}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-[12px] text-slate-600">{formatWhen(doc.lastActivityAt)}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap justify-end gap-1">
                        <IconBtn label="Open" onClick={() => router.push(`/agreements/${doc.id}`)}>
                          <Eye className="h-3.5 w-3.5" />
                        </IconBtn>
                        {doc.actions.editDraft ? (
                          <IconBtn label="Edit draft" onClick={() => router.push(`/agreements/${doc.id}`)}>
                            <Pencil className="h-3.5 w-3.5" />
                          </IconBtn>
                        ) : null}
                        {doc.actions.duplicate ? (
                          <IconBtn label="Duplicate" onClick={() => void onDuplicate(doc.id)}>
                            <Copy className="h-3.5 w-3.5" />
                          </IconBtn>
                        ) : null}
                        {doc.actions.sendForSignature ? (
                          <IconBtn label="Send for signature" onClick={() => router.push(`/agreements/${doc.id}`)}>
                            <Send className="h-3.5 w-3.5" />
                          </IconBtn>
                        ) : null}
                        {doc.actions.cancelPending ? (
                          <IconBtn label="Remind signers" onClick={() => void onRemind(doc.id)}>
                            <History className="h-3.5 w-3.5" />
                          </IconBtn>
                        ) : null}
                        {doc.actions.downloadPdf ? (
                          <a
                            title="Download PDF"
                            aria-label="Download PDF"
                            href={`/api/agreements/documents/${encodeURIComponent(doc.id)}/pdf?kind=final`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </a>
                        ) : null}
                        {doc.actions.viewHistory ? (
                          <IconBtn label="Open history" onClick={() => router.push(`/agreements/${doc.id}`)}>
                            <Eye className="h-3.5 w-3.5" />
                          </IconBtn>
                        ) : null}
                        {doc.actions.cancelPending ? (
                          <IconBtn label="Cancel pending" onClick={() => void onCancel(doc.id)}>
                            <XCircle className="h-3.5 w-3.5" />
                          </IconBtn>
                        ) : null}
                        {doc.actions.archive ? (
                          <IconBtn label="Archive" onClick={() => void onArchive(doc.id)}>
                            <Archive className="h-3.5 w-3.5" />
                          </IconBtn>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data && data.total > 0 ? (
          <div className="border-t border-slate-100 px-4 py-3">
            <OwnerListPager
              page={data.page}
              setPage={setPage}
              pageSize={data.pageSize}
              setPageSize={setPageSize}
              totalCount={data.total}
              totalPages={data.totalPages}
              rangeStart={rangeStart}
              rangeEnd={rangeEnd}
              idPrefix="agreements"
              minVisible={10}
            />
          </div>
        ) : null}
      </section>
    </div>
  );
}

function IconBtn({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50"
    >
      {children}
    </button>
  );
}
