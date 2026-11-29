"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { formatPropertyMoney } from "@/lib/properties-money";
import {
  PROPERTY_TICKET_CATEGORIES,
  propertyTicketCategoryLabel,
  propertyTicketStatusLabel,
} from "@/lib/properties-tickets";

type Lease = {
  id: string;
  status: string;
  agreedRentCents: number;
  balanceCents: number;
  property: { id: string; name: string; addressLine1: string; city: string; state: string };
  unit: { id: string; name: string };
};

type Ticket = {
  id: string;
  subject: string;
  status: string;
  statusLabel?: string;
  category: string;
  categoryLabel?: string;
  unitName: string | null;
  photoCount?: number;
  createdAt: string;
};

export default function PropertyPortalHomePage() {
  const router = useRouter();
  const [portalName, setPortalName] = useState("Tenant portal");
  const [tenantName, setTenantName] = useState("");
  const [leases, setLeases] = useState<Lease[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    leaseId: "",
    subject: "",
    body: "",
    category: "MAINTENANCE",
  });
  const [photos, setPhotos] = useState<File[]>([]);

  const load = useCallback(async () => {
    setError("");
    try {
      const [meRes, leaseRes, ticketRes] = await Promise.all([
        fetch("/api/p/me", { cache: "no-store" }),
        fetch("/api/p/leases", { cache: "no-store" }),
        fetch("/api/p/tickets", { cache: "no-store" }),
      ]);
      if (meRes.status === 401) {
        router.replace("/p/tenant/login");
        return;
      }
      if (!meRes.ok) {
        const j = await meRes.json().catch(() => ({}));
        throw new Error(j.error || "Unable to load portal");
      }
      const me = await meRes.json();
      setPortalName(me.portalName || "Tenant portal");
      setTenantName(me.tenant?.name || "");
      if (leaseRes.ok) {
        const j = await leaseRes.json();
        const nextLeases = (j.leases || []) as Lease[];
        setLeases(nextLeases);
        setForm((p) => (p.leaseId || !nextLeases[0]?.id ? p : { ...p, leaseId: nextLeases[0].id }));
      }
      if (ticketRes.ok) {
        const j = await ticketRes.json();
        setTickets(j.tickets || []);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  async function logout() {
    await fetch("/api/p/auth/logout", { method: "POST" });
    router.replace("/p/tenant/login");
  }

  async function submitTicket(e: FormEvent) {
    e.preventDefault();
    if (!form.leaseId || !form.subject.trim() || !form.body.trim()) {
      return setError("Lease, subject, and details are required.");
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/p/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to submit ticket");
      const ticketId = json.ticket?.id as string | undefined;
      if (ticketId && photos.length) {
        for (const file of photos.slice(0, 8)) {
          const fd = new FormData();
          fd.append("file", file);
          const up = await fetch(`/api/p/tickets/${ticketId}/attachments`, {
            method: "POST",
            body: fd,
          });
          if (!up.ok) {
            const uj = await up.json().catch(() => ({}));
            throw new Error(uj.error || "Ticket created, but a photo failed to upload");
          }
        }
      }
      setForm((p) => ({ ...p, subject: "", body: "", category: "MAINTENANCE" }));
      setPhotos([]);
      setShowForm(false);
      setMessage("Ticket submitted. Your property manager has been notified.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to submit ticket");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <p className="text-sm text-slate-500">Loading your portal…</p>;
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
            {portalName}
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900">
            Hi{tenantName ? `, ${tenantName.split(/\s+/)[0]}` : ""}
          </h1>
          <p className="mt-1 text-sm text-slate-500">Leases, balances, and maintenance tickets.</p>
        </div>
        <button
          type="button"
          onClick={() => void logout()}
          className="h-9 rounded-[10px] border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-600"
        >
          Sign out
        </button>
      </header>

      {error ? (
        <p className="rounded-[12px] border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="rounded-[12px] border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {message}
        </p>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">Your leases</h2>
        {leases.length === 0 ? (
          <p className="rounded-[12px] border border-dashed border-slate-200 bg-white px-4 py-6 text-sm text-slate-500">
            No leases are attached to this login yet.
          </p>
        ) : (
          <ul className="space-y-2">
            {leases.map((l) => (
              <li
                key={l.id}
                className="rounded-[12px] border border-slate-200 bg-white px-4 py-3 shadow-sm"
              >
                <p className="font-semibold text-slate-900">
                  {l.property.name} · {l.unit.name}
                </p>
                <p className="text-sm text-slate-500">
                  {l.property.addressLine1}, {l.property.city}, {l.property.state}
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  {formatPropertyMoney(l.agreedRentCents)}/mo · Balance{" "}
                  {formatPropertyMoney(l.balanceCents)} · {l.status}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Tickets</h2>
          <button
            type="button"
            className="inline-flex h-9 items-center rounded-[10px] bg-blue-600 px-3 text-sm font-semibold text-white hover:bg-blue-700"
            onClick={() => setShowForm((v) => !v)}
          >
            {showForm ? "Cancel" : "New ticket"}
          </button>
        </div>

        {showForm ? (
          <form
            onSubmit={(e) => void submitTicket(e)}
            className="space-y-3 rounded-[12px] border border-slate-200 bg-white p-4 shadow-sm"
          >
            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                Lease / unit
              </span>
              <select
                className="h-11 w-full rounded-[10px] border border-slate-200 px-3 text-sm"
                value={form.leaseId}
                onChange={(e) => setForm((p) => ({ ...p, leaseId: e.target.value }))}
                required
              >
                <option value="">Select…</option>
                {leases.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.unit.name} · {l.property.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                Category
              </span>
              <select
                className="h-11 w-full rounded-[10px] border border-slate-200 px-3 text-sm"
                value={form.category}
                onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
              >
                {PROPERTY_TICKET_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {propertyTicketCategoryLabel(c)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                Subject
              </span>
              <input
                className="h-11 w-full rounded-[10px] border border-slate-200 px-3 text-sm"
                value={form.subject}
                onChange={(e) => setForm((p) => ({ ...p, subject: e.target.value }))}
                placeholder="e.g. Leaking faucet"
                required
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                Details
              </span>
              <textarea
                className="min-h-[100px] w-full rounded-[10px] border border-slate-200 px-3 py-2 text-sm"
                value={form.body}
                onChange={(e) => setForm((p) => ({ ...p, body: e.target.value }))}
                required
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                Photos (optional)
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="block w-full text-sm text-slate-600"
                onChange={(e) => setPhotos(Array.from(e.target.files || []).slice(0, 8))}
              />
              {photos.length ? (
                <p className="mt-1 text-xs text-slate-500">{photos.length} photo(s) selected</p>
              ) : null}
            </label>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex h-11 w-full items-center justify-center rounded-[10px] bg-blue-600 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {busy ? "Submitting…" : "Submit ticket"}
            </button>
          </form>
        ) : null}

        {tickets.length === 0 ? (
          <p className="rounded-[12px] border border-dashed border-slate-200 bg-white px-4 py-6 text-sm text-slate-500">
            No tickets yet. Report maintenance or other issues here.
          </p>
        ) : (
          <ul className="space-y-2">
            {tickets.map((t) => (
              <li key={t.id}>
                <Link
                  href={`/p/tickets/${t.id}`}
                  className="block rounded-[12px] border border-slate-200 bg-white px-4 py-3 shadow-sm hover:border-slate-300"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">{t.subject}</span>
                    <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                      {t.statusLabel || propertyTicketStatusLabel(t.status)}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-500">
                    {t.categoryLabel || propertyTicketCategoryLabel(t.category)}
                    {t.unitName ? ` · ${t.unitName}` : ""}
                    {t.photoCount ? ` · ${t.photoCount} photo${t.photoCount === 1 ? "" : "s"}` : ""}
                    {` · ${new Date(t.createdAt).toLocaleString()}`}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
