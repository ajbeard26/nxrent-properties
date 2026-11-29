"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  Building2,
  DoorOpen,
  FileKey2,
  Pencil,
  Plus,
  Receipt,
  Search,
} from "lucide-react";
import { AppShell } from "@/app/_components/app-shell";
import { WorkspaceEmptyState } from "@/app/_components/workspace-empty-state";
import { WorkspaceHubHeader } from "@/app/_components/workspace-hub-header";
import {
  WorkspaceHubChromeShell,
  WorkspaceHubKpiBand,
  WorkspaceHubPrimaryButton,
} from "@/app/_components/workspace-hub-primitives";
import { PROPERTIES_PORTAL_OWNER_NAV } from "@/lib/properties-owner-nav";
import { dollarsToCents, formatPropertyMoney } from "@/lib/properties-money";
import {
  WORKSPACE_BADGE_INFO_CLASS,
  WORKSPACE_BADGE_NEUTRAL_CLASS,
  WORKSPACE_BADGE_SUCCESS_CLASS,
  WORKSPACE_BADGE_WARNING_CLASS,
  WORKSPACE_HUB_BTN_DANGER_COMPACT_CLASS,
  WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS,
  WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS,
  WORKSPACE_HUB_PAGE_CLASS,
  WORKSPACE_INPUT_CLASS,
  WORKSPACE_LINK_CLASS,
  WORKSPACE_PANEL_CLASS,
  WORKSPACE_PANEL_PAD_CLASS,
  WORKSPACE_SKELETON_CLASS,
} from "@/lib/workspace-ui";

type PropertyRow = {
  id: string;
  name: string;
  addressLine1: string;
  addressLine2?: string | null;
  city: string;
  state: string;
  postalCode: string;
  type: string;
  status: string;
  unitCount: number;
  availableUnitCount: number;
  activeLeaseCount: number;
};

type Summary = {
  propertyCount: number;
  availableUnits: number;
  activeLeases: number;
};

type FeeRow = {
  id: string;
  propertyId: string;
  propertyName: string;
  unitName: string | null;
  applicantName: string;
  applicantEmail: string;
  amountCents: number;
  status: string;
  note: string | null;
  requestedAt: string;
};

function fieldLabel(text: string) {
  return (
    <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
      {text}
    </span>
  );
}

function feeBadge(status: string) {
  if (status === "PAID") return WORKSPACE_BADGE_SUCCESS_CLASS;
  if (status === "REQUESTED") return WORKSPACE_BADGE_WARNING_CLASS;
  if (status === "WAIVED") return WORKSPACE_BADGE_INFO_CLASS;
  return WORKSPACE_BADGE_NEUTRAL_CLASS;
}

export function PropertiesHubClient() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [disabled, setDisabled] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [properties, setProperties] = useState<PropertyRow[]>([]);
  const [fees, setFees] = useState<FeeRow[]>([]);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("ACTIVE");
  const [type, setType] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<PropertyRow | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [showFeeForm, setShowFeeForm] = useState(false);
  const [feeBusy, setFeeBusy] = useState(false);
  const [form, setForm] = useState({
    name: "",
    addressLine1: "",
    city: "",
    state: "",
    postalCode: "",
    type: "MIXED_USE",
  });
  const [feeForm, setFeeForm] = useState({
    propertyId: "",
    applicantName: "",
    applicantEmail: "",
    amount: "50",
    note: "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setDisabled(false);
    setForbidden(false);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (status) params.set("status", status);
      if (type) params.set("type", type);
      const [res, feeRes] = await Promise.all([
        fetch(`/api/properties?${params.toString()}`, { cache: "no-store" }),
        fetch("/api/properties/application-fees", { cache: "no-store" }),
      ]);
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      const json = await res.json().catch(() => ({}));
      if (res.status === 404 && json.code === "PROPERTIES_MODULE_DISABLED") {
        setDisabled(true);
        setProperties([]);
        setSummary(null);
        setFees([]);
        return;
      }
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      if (!res.ok) throw new Error(json.error || "Unable to load properties");
      setSummary(json.summary);
      setProperties(json.properties || []);
      if (feeRes.ok) {
        const feeJson = await feeRes.json();
        setFees(feeJson.fees || []);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load properties");
    } finally {
      setLoading(false);
    }
  }, [q, status, type, router]);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredLabel = useMemo(() => {
    if (status === "ARCHIVED") return "Archived portfolio";
    return "Active portfolio";
  }, [status]);

  const openFeeCount = useMemo(
    () => fees.filter((f) => f.status === "REQUESTED" || f.status === "DRAFT").length,
    [fees],
  );

  async function createProperty() {
    setCreating(true);
    setError("");
    try {
      const res = await fetch("/api/properties", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to create property");
      setShowCreate(false);
      setForm({
        name: "",
        addressLine1: "",
        city: "",
        state: "",
        postalCode: "",
        type: "MIXED_USE",
      });
      router.push(`/properties/${json.property.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to create property");
    } finally {
      setCreating(false);
    }
  }

  function openEdit(p: PropertyRow) {
    setEditing(p);
    setForm({
      name: p.name,
      addressLine1: p.addressLine1,
      city: p.city,
      state: p.state,
      postalCode: p.postalCode,
      type: p.type,
    });
    setShowCreate(false);
    setShowFeeForm(false);
    setMessage("");
    setError("");
  }

  async function saveEdit() {
    if (!editing) return;
    setBusyId(editing.id);
    setError("");
    try {
      const res = await fetch(`/api/properties/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to save property");
      setEditing(null);
      setMessage("Property updated.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save property");
    } finally {
      setBusyId(null);
    }
  }

  async function archiveProperty(p: PropertyRow) {
    if (!window.confirm(`Archive “${p.name}”? History is preserved.`)) return;
    setBusyId(p.id);
    try {
      const res = await fetch(`/api/properties/${p.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archive: true }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to archive");
      setMessage("Property archived.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to archive");
    } finally {
      setBusyId(null);
    }
  }

  async function restoreProperty(p: PropertyRow) {
    setBusyId(p.id);
    try {
      const res = await fetch(`/api/properties/${p.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "ACTIVE" }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to restore");
      setMessage("Property restored.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to restore");
    } finally {
      setBusyId(null);
    }
  }

  async function requestFee() {
    const amountCents = dollarsToCents(feeForm.amount);
    if (!feeForm.propertyId) {
      setError("Select a property for the application fee.");
      return;
    }
    if (!feeForm.applicantName.trim() || !feeForm.applicantEmail.trim()) {
      setError("Applicant name and email are required.");
      return;
    }
    if (amountCents == null || amountCents <= 0) {
      setError("Enter the fee amount in dollars (e.g. 50).");
      return;
    }
    setFeeBusy(true);
    setError("");
    try {
      const res = await fetch("/api/properties/application-fees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId: feeForm.propertyId,
          applicantName: feeForm.applicantName.trim(),
          applicantEmail: feeForm.applicantEmail.trim(),
          amountCents,
          note: feeForm.note.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to request fee");
      setFeeForm({
        propertyId: "",
        applicantName: "",
        applicantEmail: "",
        amount: "50",
        note: "",
      });
      setShowFeeForm(false);
      setMessage("Application fee requested. Mark paid when you receive payment (online checkout comes later).");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to request fee");
    } finally {
      setFeeBusy(false);
    }
  }

  async function updateFee(feeId: string, action: "mark_paid" | "waive" | "cancel") {
    setBusyId(feeId);
    try {
      const res = await fetch(`/api/properties/application-fees/${feeId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to update fee");
      setMessage(
        action === "mark_paid"
          ? "Application fee marked paid."
          : action === "waive"
            ? "Application fee waived."
            : "Application fee cancelled.",
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to update fee");
    } finally {
      setBusyId(null);
    }
  }

  const formPanel = showCreate || editing ? (
    <div className={`${WORKSPACE_PANEL_CLASS} ${WORKSPACE_PANEL_PAD_CLASS} mb-4`}>
      <h2 className="text-base font-semibold text-slate-900">
        {editing ? "Edit property" : "Add property"}
      </h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {(
          [
            ["name", "Property name"],
            ["addressLine1", "Street address"],
            ["city", "City"],
            ["state", "State"],
            ["postalCode", "Postal code"],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="block">
            {fieldLabel(label)}
            <input
              className={WORKSPACE_INPUT_CLASS}
              value={form[key]}
              onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))}
            />
          </label>
        ))}
        <label className="block">
          {fieldLabel("Type")}
          <select
            className={WORKSPACE_INPUT_CLASS}
            value={form.type}
            onChange={(e) => setForm((prev) => ({ ...prev, type: e.target.value }))}
          >
            <option value="RESIDENTIAL">Residential</option>
            <option value="COMMERCIAL">Commercial</option>
            <option value="MIXED_USE">Mixed-use</option>
          </select>
        </label>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
          disabled={creating || Boolean(busyId)}
          onClick={() => void (editing ? saveEdit() : createProperty())}
        >
          {creating || busyId ? "Saving…" : editing ? "Save changes" : "Create property"}
        </button>
        <button
          type="button"
          className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
          onClick={() => {
            setShowCreate(false);
            setEditing(null);
          }}
        >
          Cancel
        </button>
      </div>
    </div>
  ) : null;

  return (
    <AppShell
      role="owner"
      navItems={PROPERTIES_PORTAL_OWNER_NAV}
      activeHref="/properties"
      shellVariant="properties"
    >
      <div className="ambient-stage owner-tenant-workspace">
        <div className={WORKSPACE_HUB_PAGE_CLASS}>
          <WorkspaceHubChromeShell>
            <WorkspaceHubHeader
              kicker="Portfolio"
              title="Properties"
              subtitle="Buildings, units, and leases — residents stay on your tenant site."
              actions={
                !disabled && !forbidden ? (
                  <WorkspaceHubPrimaryButton
                    type="button"
                    onClick={() => {
                      setShowCreate(true);
                      setEditing(null);
                      setShowFeeForm(false);
                      setForm({
                        name: "",
                        addressLine1: "",
                        city: "",
                        state: "",
                        postalCode: "",
                        type: "MIXED_USE",
                      });
                    }}
                  >
                    <Plus className="h-4 w-4" aria-hidden />
                    Add property
                  </WorkspaceHubPrimaryButton>
                ) : null
              }
            />
            {!disabled && !forbidden ? (
              <WorkspaceHubKpiBand
                loading={loading}
                items={[
                  {
                    key: "properties",
                    icon: Building2,
                    label: "Buildings",
                    value: String(summary?.propertyCount ?? 0),
                    sub: filteredLabel,
                  },
                  {
                    key: "units",
                    icon: DoorOpen,
                    label: "Open units",
                    value: String(summary?.availableUnits ?? 0),
                  },
                  {
                    key: "leases",
                    icon: FileKey2,
                    label: "Leases",
                    value: String(summary?.activeLeases ?? 0),
                  },
                  {
                    key: "fees",
                    icon: Receipt,
                    label: "Open fees",
                    value: String(openFeeCount),
                  },
                ]}
              />
            ) : null}
          </WorkspaceHubChromeShell>

          {disabled ? (
            <div className={`${WORKSPACE_PANEL_CLASS} ${WORKSPACE_PANEL_PAD_CLASS}`}>
              <WorkspaceEmptyState
                icon={Building2}
                title="Properties is not enabled"
                description="An NXRENT platform admin must enable Properties for this workspace. Workspace owners cannot activate it themselves."
              />
            </div>
          ) : forbidden ? (
            <div className={`${WORKSPACE_PANEL_CLASS} ${WORKSPACE_PANEL_PAD_CLASS}`}>
              <WorkspaceEmptyState
                icon={Building2}
                title="No Properties access"
                description="Ask your workspace owner to grant Properties permissions on your team role."
              />
            </div>
          ) : (
            <>
              {error ? (
                <p className="mb-3 rounded-[12px] border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {error}
                </p>
              ) : null}
              {message ? (
                <p className="mb-3 rounded-[12px] border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                  {message}
                </p>
              ) : null}

              <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    className={`${WORKSPACE_INPUT_CLASS} h-10 pl-9`}
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Search buildings…"
                    aria-label="Search buildings"
                  />
                </div>
                <select
                  className={`${WORKSPACE_INPUT_CLASS} h-10 w-full sm:w-[8.5rem]`}
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  aria-label="Status"
                >
                  <option value="ACTIVE">Active</option>
                  <option value="ARCHIVED">Archived</option>
                  <option value="">All statuses</option>
                </select>
                <select
                  className={`${WORKSPACE_INPUT_CLASS} h-10 w-full sm:w-40`}
                  value={type}
                  onChange={(e) => setType(e.target.value)}
                  aria-label="Type"
                >
                  <option value="">All types</option>
                  <option value="RESIDENTIAL">Residential</option>
                  <option value="COMMERCIAL">Commercial</option>
                  <option value="MIXED_USE">Mixed-use</option>
                </select>
              </div>

              {formPanel}

              {showFeeForm ? (
                <div className={`${WORKSPACE_PANEL_CLASS} ${WORKSPACE_PANEL_PAD_CLASS} mb-4`}>
                  <h2 className="text-base font-semibold text-slate-900">Request application fee</h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Track a fee request for an applicant. Online card checkout is not included yet — mark paid when
                    you receive payment outside NXRENT.
                  </p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <label className="block sm:col-span-2">
                      {fieldLabel("Property")}
                      <select
                        className={WORKSPACE_INPUT_CLASS}
                        value={feeForm.propertyId}
                        onChange={(e) => setFeeForm((p) => ({ ...p, propertyId: e.target.value }))}
                      >
                        <option value="">Select property</option>
                        {properties
                          .filter((p) => p.status === "ACTIVE")
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label className="block">
                      {fieldLabel("Applicant name")}
                      <input
                        className={WORKSPACE_INPUT_CLASS}
                        value={feeForm.applicantName}
                        onChange={(e) => setFeeForm((p) => ({ ...p, applicantName: e.target.value }))}
                      />
                    </label>
                    <label className="block">
                      {fieldLabel("Applicant email")}
                      <input
                        className={WORKSPACE_INPUT_CLASS}
                        type="email"
                        value={feeForm.applicantEmail}
                        onChange={(e) => setFeeForm((p) => ({ ...p, applicantEmail: e.target.value }))}
                      />
                    </label>
                    <label className="block">
                      {fieldLabel("Fee amount ($)")}
                      <input
                        className={WORKSPACE_INPUT_CLASS}
                        inputMode="decimal"
                        value={feeForm.amount}
                        onChange={(e) => setFeeForm((p) => ({ ...p, amount: e.target.value }))}
                      />
                    </label>
                    <label className="block">
                      {fieldLabel("Note (optional)")}
                      <input
                        className={WORKSPACE_INPUT_CLASS}
                        value={feeForm.note}
                        onChange={(e) => setFeeForm((p) => ({ ...p, note: e.target.value }))}
                        placeholder="Unit interest, payment instructions…"
                      />
                    </label>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                      disabled={feeBusy}
                      onClick={() => void requestFee()}
                    >
                      {feeBusy ? "Saving…" : "Create fee request"}
                    </button>
                    <button
                      type="button"
                      className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                      onClick={() => setShowFeeForm(false)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}

              <div className={`${WORKSPACE_PANEL_CLASS} overflow-hidden`}>
                {loading ? (
                  <div className={`${WORKSPACE_PANEL_PAD_CLASS} space-y-3`}>
                    <div className={`${WORKSPACE_SKELETON_CLASS} h-10`} />
                    <div className={`${WORKSPACE_SKELETON_CLASS} h-10`} />
                  </div>
                ) : properties.length === 0 ? (
                  <div className={WORKSPACE_PANEL_PAD_CLASS}>
                    <WorkspaceEmptyState
                      icon={Building2}
                      title="No properties yet"
                      description="Add your first building to track units, leases, and notices."
                      action={
                        <button
                          type="button"
                          className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                          onClick={() => setShowCreate(true)}
                        >
                          Add property
                        </button>
                      }
                    />
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50/80 text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                        <tr>
                          <th className="px-4 py-3">Property</th>
                          <th className="px-4 py-3">Type</th>
                          <th className="px-4 py-3">Units</th>
                          <th className="px-4 py-3">Available</th>
                          <th className="px-4 py-3">Leases</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="px-4 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {properties.map((p) => (
                          <tr
                            key={p.id}
                            className="border-b border-slate-100 transition-colors last:border-0 hover:bg-slate-50/70"
                          >
                            <td className="px-4 py-3.5">
                              <Link
                                href={`/properties/${p.id}`}
                                className="font-semibold text-slate-900 hover:text-blue-700"
                              >
                                {p.name}
                              </Link>
                              <div className="mt-0.5 text-xs text-slate-500">
                                {p.addressLine1}, {p.city}, {p.state} {p.postalCode}
                              </div>
                            </td>
                            <td className="px-4 py-3.5">
                              <span className={WORKSPACE_BADGE_NEUTRAL_CLASS}>
                                {p.type.replace(/_/g, " ")}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 tabular-nums text-slate-700">{p.unitCount}</td>
                            <td className="px-4 py-3.5 tabular-nums text-slate-700">
                              {p.availableUnitCount}
                            </td>
                            <td className="px-4 py-3.5 tabular-nums text-slate-700">
                              {p.activeLeaseCount}
                            </td>
                            <td className="px-4 py-3.5">
                              <span
                                className={
                                  p.status === "ACTIVE"
                                    ? WORKSPACE_BADGE_SUCCESS_CLASS
                                    : WORKSPACE_BADGE_INFO_CLASS
                                }
                              >
                                {p.status === "ACTIVE" ? "Active" : p.status}
                              </span>
                            </td>
                            <td className="px-4 py-3.5">
                              <div className="flex flex-wrap justify-end gap-1.5">
                                <Link
                                  href={`/properties/${p.id}`}
                                  className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                                >
                                  Open
                                </Link>
                                <button
                                  type="button"
                                  className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                                  disabled={busyId === p.id}
                                  onClick={() => openEdit(p)}
                                  aria-label={`Edit ${p.name}`}
                                >
                                  <Pencil className="h-3.5 w-3.5" aria-hidden />
                                </button>
                                {p.status === "ACTIVE" ? (
                                  <button
                                    type="button"
                                    className={WORKSPACE_HUB_BTN_DANGER_COMPACT_CLASS}
                                    disabled={busyId === p.id}
                                    onClick={() => void archiveProperty(p)}
                                    aria-label={`Archive ${p.name}`}
                                  >
                                    <Archive className="h-3.5 w-3.5" aria-hidden />
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                                    disabled={busyId === p.id}
                                    onClick={() => void restoreProperty(p)}
                                    aria-label={`Restore ${p.name}`}
                                  >
                                    <ArchiveRestore className="h-3.5 w-3.5" aria-hidden />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className={`${WORKSPACE_PANEL_CLASS} ${WORKSPACE_PANEL_PAD_CLASS} mt-4`}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                      Applications
                    </p>
                    <h2 className="text-sm font-semibold text-slate-900">Fees</h2>
                  </div>
                  <button
                    type="button"
                    className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                    onClick={() => {
                      setShowFeeForm(true);
                      setShowCreate(false);
                      setEditing(null);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden />
                    Request fee
                  </button>
                </div>
                {fees.length === 0 ? (
                  <WorkspaceEmptyState
                    icon={Receipt}
                    title="No fees yet"
                    description="Track application fees here. Collect payment outside NXRENT, then mark paid."
                  />
                ) : (
                  <ul className="space-y-2">
                    {fees.map((f) => (
                      <li
                        key={f.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-slate-200/90 bg-slate-50/60 px-3 py-3 text-sm"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900">
                            {f.applicantName} · {formatPropertyMoney(f.amountCents)}
                          </div>
                          <div className="text-xs text-slate-500">
                            {f.propertyName}
                            {f.unitName ? ` · ${f.unitName}` : ""} · {f.applicantEmail}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={feeBadge(f.status)}>{f.status}</span>
                          {f.status === "REQUESTED" || f.status === "DRAFT" ? (
                            <>
                              <button
                                type="button"
                                className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                                disabled={busyId === f.id}
                                onClick={() => void updateFee(f.id, "mark_paid")}
                              >
                                Mark paid
                              </button>
                              <button
                                type="button"
                                className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                                disabled={busyId === f.id}
                                onClick={() => void updateFee(f.id, "waive")}
                              >
                                Waive
                              </button>
                              <button
                                type="button"
                                className={WORKSPACE_HUB_BTN_DANGER_COMPACT_CLASS}
                                disabled={busyId === f.id}
                                onClick={() => void updateFee(f.id, "cancel")}
                              >
                                Cancel
                              </button>
                            </>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </AppShell>
  );
}
