"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  DoorOpen,
  FileSignature,
  LifeBuoy,
  Mail,
  Pencil,
  Phone,
  ScrollText,
  Settings2,
  Trash2,
  Users,
} from "lucide-react";

import { AppShell } from "@/app/_components/app-shell";
import { WorkspaceHubHeader } from "@/app/_components/workspace-hub-header";
import {
  WorkspaceHubChromeShell,
  WorkspaceHubKpiBand,
} from "@/app/_components/workspace-hub-primitives";
import { PROPERTIES_PORTAL_OWNER_NAV } from "@/lib/properties-owner-nav";
import { formatPropertyMoney } from "@/lib/properties-money";
import {
  propertyTicketPriorityLabel,
  propertyTicketStatusLabel,
} from "@/lib/properties-tickets";
import {
  WORKSPACE_BADGE_DANGER_CLASS,
  WORKSPACE_BADGE_INFO_CLASS,
  WORKSPACE_BADGE_NEUTRAL_CLASS,
  WORKSPACE_BADGE_SUCCESS_CLASS,
  WORKSPACE_BADGE_WARNING_CLASS,
  WORKSPACE_HUB_BTN_DANGER_COMPACT_CLASS,
  WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS,
  WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS,
  WORKSPACE_HUB_PAGE_CLASS,
  WORKSPACE_INPUT_CLASS,
  WORKSPACE_PANEL_CLASS,
  WORKSPACE_PANEL_PAD_CLASS,
  WORKSPACE_SKELETON_CLASS,
} from "@/lib/workspace-ui";

type PortalInfo = {
  portalDisplayName: string | null;
  portalUrl: string | null;
  tenantSignInUrl: string | null;
  portalConnectionStatus: string;
};

type TenantLease = {
  id: string;
  status: string;
  startDate: string;
  endDate: string | null;
  agreedRentCents: number;
  dueDay: number;
  balanceCents: number;
  isPrimary: boolean;
  property: {
    id: string;
    name: string;
    addressLine1: string;
    city: string;
    state: string;
    postalCode: string;
  };
  unit: {
    id: string;
    name: string;
    type: string;
    squareFeet: number | null;
    bedrooms: number | null;
    bathrooms: number | null;
    floorLabel: string | null;
    whatsIncluded: string | null;
    description: string | null;
    askingRentCents: number;
  };
  agreement: { id: string; title: string; status: string; lastActivityAt: string } | null;
};

type TenantTicket = {
  id: string;
  subject: string;
  status: string;
  priority: string;
  createdAt: string;
  propertyId: string;
  propertyName: string;
  unitName: string | null;
};

type TenantProfile = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  createdAt: string;
  updatedAt: string;
  canSignIn: boolean;
  hasActiveSession: boolean;
  accessStatus: "ready" | "invite_pending" | "not_invited" | string;
  pendingInvite: { id: string; expiresAt: string; createdAt: string } | null;
  sessions: { id: string; createdAt: string; lastSeenAt: string | null; expiresAt: string }[];
  leases: TenantLease[];
  tickets: TenantTicket[];
};

const LEASE_STATUS_LABEL: Record<string, string> = {
  DRAFT: "Draft",
  ACTIVE: "Active",
  ENDED: "Ended",
};

function fieldLabel(text: string) {
  return (
    <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
      {text}
    </span>
  );
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[parts.length - 1]?.[0] ?? ""}`.toUpperCase();
}

function accessBadge(status: string | undefined) {
  if (status === "ready") return WORKSPACE_BADGE_SUCCESS_CLASS;
  if (status === "invite_pending") return WORKSPACE_BADGE_WARNING_CLASS;
  return WORKSPACE_BADGE_NEUTRAL_CLASS;
}

function accessLabel(status: string | undefined) {
  if (status === "ready") return "Can sign in";
  if (status === "invite_pending") return "Invite pending";
  return "Not invited";
}

function leaseStatusBadge(status: string) {
  if (status === "ACTIVE") return WORKSPACE_BADGE_SUCCESS_CLASS;
  if (status === "DRAFT") return WORKSPACE_BADGE_INFO_CLASS;
  if (status === "ENDED") return WORKSPACE_BADGE_WARNING_CLASS;
  return WORKSPACE_BADGE_NEUTRAL_CLASS;
}

function balanceBadge(cents: number) {
  if (cents > 0) return WORKSPACE_BADGE_DANGER_CLASS;
  if (cents < 0) return WORKSPACE_BADGE_INFO_CLASS;
  return WORKSPACE_BADGE_SUCCESS_CLASS;
}

function formatDate(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso.includes("T") ? iso : `${iso.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function trimNum(n: number) {
  return Number.isInteger(n) ? String(n) : String(n);
}

function unitSpecLine(unit: TenantLease["unit"]) {
  const parts: string[] = [];
  if (unit.squareFeet != null && unit.squareFeet > 0) {
    parts.push(`${unit.squareFeet.toLocaleString()} sq ft`);
  }
  if (unit.bedrooms != null) {
    parts.push(unit.bedrooms === 0 ? "Studio" : `${trimNum(unit.bedrooms)} bed`);
  }
  if (unit.bathrooms != null) parts.push(`${trimNum(unit.bathrooms)} bath`);
  if (unit.floorLabel?.trim()) parts.push(unit.floorLabel.trim());
  return parts.join(" · ");
}

function parseAmenities(raw: string | null | undefined): string[] {
  if (!raw?.trim()) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,;\n]+/)) {
    const item = part.trim().replace(/\s+/g, " ");
    if (!item) continue;
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

export function PropertyTenantProfileClient({ tenantId }: { tenantId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const fromPropertyId = searchParams.get("from")?.trim() || "";

  const [tenant, setTenant] = useState<TenantProfile | null>(null);
  const [portal, setPortal] = useState<PortalInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "" });
  const [lastInvite, setLastInvite] = useState<{
    token: string;
    inviteUrl: string | null;
    expiresAt: string;
  } | null>(null);

  const backHref = fromPropertyId
    ? `/properties/${fromPropertyId}?tab=tenants`
    : "/properties";

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await fetch(`/api/properties/tenants/${tenantId}`, { cache: "no-store" });
      if (res.status === 401) {
        router.push(`/p/owner/login?next=/properties/tenants/${tenantId}`);
        return;
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Unable to load tenant");
        setTenant(null);
        return;
      }
      setTenant(json.tenant);
      setPortal(json.portal || null);
      setForm({
        name: json.tenant?.name || "",
        phone: json.tenant?.phone || "",
      });
    } finally {
      setLoading(false);
    }
  }, [tenantId, router]);

  useEffect(() => {
    void load();
  }, [load]);

  const activeLeases = useMemo(
    () => (tenant?.leases || []).filter((l) => l.status === "ACTIVE"),
    [tenant],
  );
  const openTickets = useMemo(
    () =>
      (tenant?.tickets || []).filter((t) => t.status === "OPEN" || t.status === "IN_PROGRESS")
        .length,
    [tenant],
  );

  function flash(msg: string) {
    setMessage(msg);
    setError("");
  }

  async function saveProfile() {
    if (!form.name.trim()) return setError("Name is required.");
    setBusy("save");
    try {
      const res = await fetch(`/api/properties/tenants/${tenantId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update",
          name: form.name.trim(),
          phone: form.phone.trim() || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to save");
      flash("Profile saved.");
      setEditing(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save");
    } finally {
      setBusy(null);
    }
  }

  async function tenantAction(action: "invite" | "resend_invite" | "revoke_sessions" | "remove") {
    if (!tenant) return;
    if (action === "remove" && !window.confirm(`Remove tenant “${tenant.name}”? Login access will be revoked.`)) {
      return;
    }
    if (
      action === "revoke_sessions" &&
      !window.confirm(`Sign ${tenant.name} out of all portal sessions?`)
    ) {
      return;
    }
    setBusy(action);
    try {
      const res = await fetch(`/api/properties/tenants/${tenantId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, sendEmail: true }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to update tenant");
      if (json.invite?.token) {
        setLastInvite({
          token: json.invite.token,
          inviteUrl: json.invite.inviteUrl || null,
          expiresAt: json.invite.expiresAt,
        });
        flash(json.emailed ? `Invite sent to ${tenant.email}.` : "Invite ready — copy the link below.");
      } else if (action === "revoke_sessions") {
        flash(`Signed out ${json.revoked ?? 0} session(s).`);
      } else if (action === "remove") {
        flash("Tenant removed.");
        router.push(backHref);
        return;
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to update tenant");
    } finally {
      setBusy(null);
    }
  }

  async function copyInvite() {
    if (!lastInvite) return;
    const value = lastInvite.inviteUrl || lastInvite.token;
    try {
      await navigator.clipboard.writeText(value);
      flash("Invite copied.");
    } catch {
      setError("Could not copy invite.");
    }
  }

  const avatarTone =
    tenant?.accessStatus === "ready"
      ? "bg-emerald-50 text-emerald-700 ring-emerald-100"
      : tenant?.accessStatus === "invite_pending"
        ? "bg-amber-50 text-amber-800 ring-amber-100"
        : "bg-slate-50 text-slate-500 ring-slate-200";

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
              kicker="Tenant profile"
              title={tenant?.name || (loading ? "Loading…" : "Tenant")}
              subtitle={
                tenant
                  ? `${tenant.email}${tenant.phone?.trim() ? ` · ${tenant.phone}` : ""}`
                  : "Contact, leases, amenities, and portal access"
              }
              actions={
                <div className="flex flex-wrap gap-2">
                  <Link href={backHref} className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}>
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
                    {fromPropertyId ? "Back to building" : "Portfolio"}
                  </Link>
                  <Link href="/properties/settings" className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}>
                    <Settings2 className="h-3.5 w-3.5" aria-hidden />
                    Portal
                  </Link>
                  {tenant ? (
                    <button
                      type="button"
                      className={
                        tenant.accessStatus === "ready"
                          ? WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS
                          : WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS
                      }
                      disabled={Boolean(busy)}
                      onClick={() =>
                        void tenantAction(
                          tenant.accessStatus === "invite_pending" || tenant.accessStatus === "ready"
                            ? "resend_invite"
                            : "invite",
                        )
                      }
                    >
                      {tenant.accessStatus === "ready"
                        ? "Reset invite"
                        : tenant.accessStatus === "invite_pending"
                          ? "Resend invite"
                          : "Send invite"}
                    </button>
                  ) : null}
                </div>
              }
            />
            <WorkspaceHubKpiBand
              loading={loading}
              items={[
                {
                  key: "access",
                  icon: Users,
                  label: "Portal",
                  value: tenant ? accessLabel(tenant.accessStatus) : "—",
                  sub: tenant?.hasActiveSession ? "Signed in now" : "No active session",
                },
                {
                  key: "leases",
                  icon: ScrollText,
                  label: "Active leases",
                  value: String(activeLeases.length),
                  sub: `${tenant?.leases.length ?? 0} total`,
                },
                {
                  key: "tickets",
                  icon: LifeBuoy,
                  label: "Open tickets",
                  value: String(openTickets),
                },
                {
                  key: "added",
                  icon: Building2,
                  label: "Added",
                  value: tenant ? formatDate(tenant.createdAt) : "—",
                },
              ]}
            />
          </WorkspaceHubChromeShell>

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

          {lastInvite ? (
            <div className="mb-3 rounded-[12px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
              <p className="font-semibold">Invite link</p>
              <p className="mt-1 text-xs text-amber-800">
                Expires {new Date(lastInvite.expiresAt).toLocaleString()}. Copy now — shown once.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <code className="max-w-full flex-1 break-all rounded-[10px] border border-amber-200 bg-white px-2 py-1.5 text-xs">
                  {lastInvite.inviteUrl || lastInvite.token}
                </code>
                <button
                  type="button"
                  className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                  onClick={() => void copyInvite()}
                >
                  Copy
                </button>
              </div>
            </div>
          ) : null}

          {loading && !tenant ? (
            <div className={`${WORKSPACE_PANEL_CLASS} ${WORKSPACE_PANEL_PAD_CLASS} space-y-3`}>
              <div className={`${WORKSPACE_SKELETON_CLASS} h-16`} />
              <div className={`${WORKSPACE_SKELETON_CLASS} h-40`} />
            </div>
          ) : !tenant ? (
            <div className={`${WORKSPACE_PANEL_CLASS} ${WORKSPACE_PANEL_PAD_CLASS}`}>
              <p className="text-sm text-slate-600">Tenant not found.</p>
              <Link href={backHref} className={`${WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS} mt-3`}>
                Go back
              </Link>
            </div>
          ) : (
            <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
              <aside className="space-y-4">
                <section className={`${WORKSPACE_PANEL_CLASS} ${WORKSPACE_PANEL_PAD_CLASS}`}>
                  <div className="flex items-start gap-3">
                    <div
                      className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-base font-bold ring-1 ${avatarTone}`}
                      aria-hidden
                    >
                      {initials(tenant.name)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-semibold text-slate-900">{tenant.name}</h2>
                        <span className={accessBadge(tenant.accessStatus)}>
                          {accessLabel(tenant.accessStatus)}
                        </span>
                        {tenant.hasActiveSession ? (
                          <span className={WORKSPACE_BADGE_INFO_CLASS}>Signed in</span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-sm text-slate-500">Added {formatDate(tenant.createdAt)}</p>
                    </div>
                  </div>

                  <div className="mt-4 space-y-2">
                    <div className="rounded-[10px] border border-slate-200/90 bg-slate-50/80 px-3 py-2.5">
                      <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                        Email
                      </p>
                      <p className="mt-1 flex items-center gap-1.5 break-all text-sm font-medium text-slate-900">
                        <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden />
                        {tenant.email}
                      </p>
                    </div>
                    <div className="rounded-[10px] border border-slate-200/90 bg-slate-50/80 px-3 py-2.5">
                      <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                        Phone
                      </p>
                      <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-slate-900">
                        <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden />
                        {tenant.phone?.trim() || "Not set"}
                      </p>
                    </div>
                  </div>

                  {editing ? (
                    <div className="mt-4 rounded-[12px] border border-dashed border-slate-300 bg-slate-50/70 p-3">
                      <p className="text-sm font-semibold text-slate-900">Edit profile</p>
                      <div className="mt-3 grid gap-3">
                        <label className="block">
                          {fieldLabel("Name")}
                          <input
                            className={WORKSPACE_INPUT_CLASS}
                            value={form.name}
                            onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                          />
                        </label>
                        <label className="block">
                          {fieldLabel("Phone")}
                          <input
                            className={WORKSPACE_INPUT_CLASS}
                            type="tel"
                            value={form.phone}
                            onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                          />
                        </label>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                          disabled={busy === "save"}
                          onClick={() => void saveProfile()}
                        >
                          {busy === "save" ? "Saving…" : "Save"}
                        </button>
                        <button
                          type="button"
                          className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                          onClick={() => {
                            setEditing(false);
                            setForm({ name: tenant.name, phone: tenant.phone || "" });
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {tenant.pendingInvite ? (
                    <div className="mt-4 rounded-[10px] border border-amber-200 bg-amber-50/80 px-3 py-2.5 text-sm text-amber-950">
                      Invite pending · expires {formatDate(tenant.pendingInvite.expiresAt)}
                    </div>
                  ) : null}

                  {portal?.tenantSignInUrl ? (
                    <div className="mt-4 rounded-[10px] border border-slate-200 bg-slate-50/80 px-3 py-2.5">
                      <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                        Tenant portal
                      </p>
                      <a
                        href={portal.tenantSignInUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1 block break-all text-sm font-medium text-blue-600 hover:text-blue-800"
                      >
                        {portal.tenantSignInUrl}
                      </a>
                    </div>
                  ) : null}

                  <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                    {!editing ? (
                      <button
                        type="button"
                        className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                        onClick={() => setEditing(true)}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden />
                        Edit profile
                      </button>
                    ) : null}
                    {tenant.accessStatus === "ready" ? (
                      <button
                        type="button"
                        className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                        disabled={Boolean(busy)}
                        onClick={() => void tenantAction("revoke_sessions")}
                      >
                        Sign out sessions
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className={WORKSPACE_HUB_BTN_DANGER_COMPACT_CLASS}
                      disabled={Boolean(busy)}
                      onClick={() => void tenantAction("remove")}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      Remove
                    </button>
                  </div>
                </section>
              </aside>

              <div className="space-y-4">
                <section className={`${WORKSPACE_PANEL_CLASS} ${WORKSPACE_PANEL_PAD_CLASS}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                        Leases & units
                      </p>
                      <h3 className="mt-0.5 text-sm font-semibold text-slate-900">
                        Homes and what’s included
                      </h3>
                    </div>
                    {fromPropertyId ? (
                      <Link
                        href={`/properties/${fromPropertyId}?tab=leases`}
                        className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                      >
                        Manage leases
                      </Link>
                    ) : null}
                  </div>

                  {tenant.leases.length === 0 ? (
                    <p className="mt-4 text-sm text-slate-500">
                      Not on a lease yet. Attach them from a building’s Leases tab.
                    </p>
                  ) : (
                    <ul className="mt-4 grid gap-3">
                      {tenant.leases.map((lease) => {
                        const specs = unitSpecLine(lease.unit);
                        const amenities = parseAmenities(lease.unit.whatsIncluded);
                        return (
                          <li
                            key={lease.id}
                            className={`overflow-hidden rounded-[12px] border bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${
                              lease.status === "ACTIVE"
                                ? "border-emerald-200/80"
                                : "border-slate-200"
                            }`}
                          >
                            <div className="p-4">
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <h4 className="text-base font-semibold text-slate-900">
                                      {lease.unit.name}
                                    </h4>
                                    <span className={leaseStatusBadge(lease.status)}>
                                      {LEASE_STATUS_LABEL[lease.status] || lease.status}
                                    </span>
                                    {lease.isPrimary ? (
                                      <span className={WORKSPACE_BADGE_NEUTRAL_CLASS}>Primary</span>
                                    ) : null}
                                  </div>
                                  <p className="mt-1 text-sm text-slate-600">
                                    <Link
                                      href={`/properties/${lease.property.id}`}
                                      className="font-medium text-blue-600 hover:text-blue-800"
                                    >
                                      {lease.property.name}
                                    </Link>
                                    <span className="text-slate-400"> · </span>
                                    {lease.property.addressLine1}, {lease.property.city},{" "}
                                    {lease.property.state}
                                  </p>
                                  {specs ? (
                                    <p className="mt-1.5 text-sm font-medium text-slate-700">{specs}</p>
                                  ) : null}
                                </div>
                                <div className="text-right">
                                  <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                                    Rent
                                  </p>
                                  <p className="text-lg font-semibold tabular-nums text-slate-900">
                                    {formatPropertyMoney(lease.agreedRentCents)}
                                    <span className="text-sm font-medium text-slate-500">/mo</span>
                                  </p>
                                  <p className="mt-1">
                                    <span className={balanceBadge(lease.balanceCents)}>
                                      Bal {formatPropertyMoney(lease.balanceCents)}
                                    </span>
                                  </p>
                                </div>
                              </div>

                              {amenities.length ? (
                                <div className="mt-3">
                                  <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                                    Amenities included
                                  </p>
                                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                                    {amenities.map((item) => (
                                      <span
                                        key={item.toLowerCase()}
                                        className="inline-flex items-center rounded-full border border-slate-200/90 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600"
                                      >
                                        {item}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              ) : null}

                              {lease.unit.description?.trim() ? (
                                <p className="mt-3 text-sm leading-relaxed text-slate-500">
                                  {lease.unit.description.trim()}
                                </p>
                              ) : null}

                              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                                <div className="rounded-[10px] border border-slate-200/90 bg-slate-50/80 px-2.5 py-2">
                                  <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                                    Due
                                  </p>
                                  <p className="mt-0.5 text-sm font-semibold text-slate-900">
                                    Day {lease.dueDay}
                                  </p>
                                </div>
                                <div className="rounded-[10px] border border-slate-200/90 bg-slate-50/80 px-2.5 py-2">
                                  <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                                    Started
                                  </p>
                                  <p className="mt-0.5 text-sm font-semibold text-slate-900">
                                    {formatDate(lease.startDate)}
                                  </p>
                                </div>
                                <div className="rounded-[10px] border border-slate-200/90 bg-slate-50/80 px-2.5 py-2">
                                  <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                                    Ends
                                  </p>
                                  <p className="mt-0.5 text-sm font-semibold text-slate-900">
                                    {formatDate(lease.endDate)}
                                  </p>
                                </div>
                                <div className="rounded-[10px] border border-slate-200/90 bg-slate-50/80 px-2.5 py-2">
                                  <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                                    Agreement
                                  </p>
                                  <p className="mt-0.5 text-sm font-semibold text-slate-900">
                                    {lease.agreement
                                      ? lease.agreement.status === "COMPLETED"
                                        ? "Signed"
                                        : "In progress"
                                      : "None"}
                                  </p>
                                </div>
                              </div>

                              <div className="mt-3 flex flex-wrap gap-2">
                                <Link
                                  href={`/properties/${lease.property.id}?tab=leases`}
                                  className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                                >
                                  <DoorOpen className="h-3.5 w-3.5" aria-hidden />
                                  Open building
                                </Link>
                                {lease.agreement ? (
                                  <Link
                                    href={`/agreements/${lease.agreement.id}`}
                                    className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                                  >
                                    <FileSignature className="h-3.5 w-3.5" aria-hidden />
                                    Open agreement
                                  </Link>
                                ) : (
                                  <Link
                                    href={`/agreements/new?propertyLeaseId=${encodeURIComponent(lease.id)}`}
                                    className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                                  >
                                    <FileSignature className="h-3.5 w-3.5" aria-hidden />
                                    Create agreement
                                  </Link>
                                )}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>

                <section className={`${WORKSPACE_PANEL_CLASS} ${WORKSPACE_PANEL_PAD_CLASS}`}>
                  <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                    Recent tickets
                  </p>
                  <h3 className="mt-0.5 text-sm font-semibold text-slate-900">Support history</h3>
                  {tenant.tickets.length === 0 ? (
                    <p className="mt-3 text-sm text-slate-500">No tickets yet.</p>
                  ) : (
                    <ul className="mt-3 divide-y divide-slate-100 overflow-hidden rounded-[12px] border border-slate-200">
                      {tenant.tickets.map((ticket) => (
                        <li key={ticket.id} className="flex flex-wrap items-center justify-between gap-2 bg-white px-3 py-2.5">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900">
                              {ticket.subject}
                            </p>
                            <p className="text-xs text-slate-500">
                              {ticket.propertyName}
                              {ticket.unitName ? ` · ${ticket.unitName}` : ""} ·{" "}
                              {formatDate(ticket.createdAt)}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={WORKSPACE_BADGE_NEUTRAL_CLASS}>
                              {propertyTicketStatusLabel(ticket.status)}
                            </span>
                            <span className={WORKSPACE_BADGE_NEUTRAL_CLASS}>
                              {propertyTicketPriorityLabel(ticket.priority)}
                            </span>
                            <Link
                              href={`/properties/${ticket.propertyId}?tab=tickets&ticket=${ticket.id}`}
                              className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                            >
                              View
                            </Link>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
