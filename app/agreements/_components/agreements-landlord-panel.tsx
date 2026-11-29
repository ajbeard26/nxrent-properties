"use client";

import { useCallback, useEffect, useState } from "react";
import { Building2, Loader2 } from "lucide-react";
import {
  WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS,
  WORKSPACE_INPUT_CLASS,
  WORKSPACE_PANEL_CLASS,
} from "@/lib/workspace-ui";
import { OwnerField } from "@/app/tenants/_components/tenant-ui-shared";

type OwnerForm = {
  salonName: string;
  ownerPersonalName: string;
  coOwnerDisplayName: string;
  leaseLandlordDisplayName: string;
  address: string;
  city: string;
  state: string;
  zipCode: string;
  locationId: string;
  contactEmail: string;
};

const emptyForm = (): OwnerForm => ({
  salonName: "",
  ownerPersonalName: "",
  coOwnerDisplayName: "",
  leaseLandlordDisplayName: "",
  address: "",
  city: "",
  state: "",
  zipCode: "",
  locationId: "",
  contactEmail: "",
});

export function AgreementsLandlordPanel() {
  const [form, setForm] = useState<OwnerForm>(emptyForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [hidden, setHidden] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setErr("");
    try {
      const res = await fetch("/api/contracts/workspace", { cache: "no-store" });
      const data = (await res.json()) as {
        planLocked?: boolean;
        error?: string;
        owner?: {
          salonName?: string | null;
          ownerPersonalName?: string | null;
          leaseLandlordDisplayName?: string | null;
          leaseCoOwnerDisplayName?: string | null;
          contactEmail?: string | null;
          primaryLocation?: {
            id: string;
            address: string | null;
            city: string | null;
            state: string | null;
            zipCode: string | null;
          } | null;
        };
      };
      if (!res.ok) {
        setErr(data.error || "Unable to load landlord details.");
        return;
      }
      if (data.planLocked) {
        setHidden(true);
        return;
      }
      const o = data.owner;
      const loc = o?.primaryLocation;
      setForm({
        salonName: o?.salonName || "",
        ownerPersonalName: o?.ownerPersonalName || "",
        coOwnerDisplayName: o?.leaseCoOwnerDisplayName || "",
        leaseLandlordDisplayName: o?.leaseLandlordDisplayName || "",
        address: loc?.address || "",
        city: loc?.city || "",
        state: loc?.state || "",
        zipCode: loc?.zipCode || "",
        locationId: loc?.id || "",
        contactEmail: o?.contactEmail || "",
      });
    } catch {
      setErr("Unable to load landlord details.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    setSaving(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch("/api/contracts/owner-info", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          salonName: form.salonName,
          ownerPersonalName: form.ownerPersonalName,
          leaseCoOwnerDisplayName: form.coOwnerDisplayName,
          leaseLandlordDisplayName: form.leaseLandlordDisplayName,
          address: form.address,
          city: form.city,
          state: form.state,
          zipCode: form.zipCode,
          locationId: form.locationId || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setErr(data.error || "Could not save landlord details.");
        return;
      }
      setMsg("Owner and landlord details saved. New agreement merge fields will use the updated information.");
      void load();
    } catch {
      setErr("Could not save landlord details.");
    } finally {
      setSaving(false);
    }
  }

  if (hidden) return null;

  return (
    <section className={`${WORKSPACE_PANEL_CLASS} p-5`} aria-label="Owner and landlord details">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
            <Building2 className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold tracking-tight text-slate-900">Owner & landlord details</h2>
            <p className="mt-0.5 max-w-xl text-sm text-slate-500">
              These details fill the owner, salon, and address merge fields in new agreement templates.
            </p>
          </div>
        </div>
        <button
          type="button"
          className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
          disabled={loading || saving}
          onClick={() => void save()}
        >
          {saving ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              Saving…
            </>
          ) : (
            "Save"
          )}
        </button>
      </div>

      {loading ? (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/80 px-4 py-6 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden />
          Loading landlord details…
        </div>
      ) : (
        <>
          {err ? <p className="mt-3 text-sm text-rose-600">{err}</p> : null}
          {msg ? <p className="mt-3 text-sm text-emerald-700">{msg}</p> : null}
          <div className="owner-form-two-col mt-4">
            <OwnerField label="Business / salon name">
              <input
                className={WORKSPACE_INPUT_CLASS}
                value={form.salonName}
                onChange={(e) => setForm((s) => ({ ...s, salonName: e.target.value }))}
              />
            </OwnerField>
            <OwnerField label="Owner name">
              <input
                className={WORKSPACE_INPUT_CLASS}
                value={form.ownerPersonalName}
                onChange={(e) => setForm((s) => ({ ...s, ownerPersonalName: e.target.value }))}
              />
            </OwnerField>
            <OwnerField label="Co-owner (optional)">
              <input
                className={WORKSPACE_INPUT_CLASS}
                value={form.coOwnerDisplayName}
                onChange={(e) => setForm((s) => ({ ...s, coOwnerDisplayName: e.target.value }))}
                placeholder="Second landlord name"
              />
            </OwnerField>
            <OwnerField label="Name on contract (optional)">
              <input
                className={WORKSPACE_INPUT_CLASS}
                value={form.leaseLandlordDisplayName}
                onChange={(e) => setForm((s) => ({ ...s, leaseLandlordDisplayName: e.target.value }))}
                placeholder="Legal or DBA override"
              />
            </OwnerField>
            <OwnerField label="Street address">
              <input
                className={WORKSPACE_INPUT_CLASS}
                value={form.address}
                onChange={(e) => setForm((s) => ({ ...s, address: e.target.value }))}
                placeholder="Primary location street"
              />
            </OwnerField>
            <OwnerField label="City">
              <input
                className={WORKSPACE_INPUT_CLASS}
                value={form.city}
                onChange={(e) => setForm((s) => ({ ...s, city: e.target.value }))}
              />
            </OwnerField>
            <OwnerField label="State">
              <input
                className={WORKSPACE_INPUT_CLASS}
                value={form.state}
                onChange={(e) => setForm((s) => ({ ...s, state: e.target.value }))}
              />
            </OwnerField>
            <OwnerField label="ZIP">
              <input
                className={WORKSPACE_INPUT_CLASS}
                value={form.zipCode}
                onChange={(e) => setForm((s) => ({ ...s, zipCode: e.target.value }))}
              />
            </OwnerField>
            <OwnerField label="Account email" hint="From your workspace account (read-only).">
              <input className={`${WORKSPACE_INPUT_CLASS} bg-slate-50 text-slate-600`} readOnly value={form.contactEmail} />
            </OwnerField>
          </div>
        </>
      )}
    </section>
  );
}
