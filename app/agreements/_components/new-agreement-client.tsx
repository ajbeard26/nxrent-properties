"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { AGREEMENT_LEGAL_DISCLAIMER } from "@/lib/agreements/platform-templates";
import {
  WORKSPACE_HUB_BTN_PRIMARY_CLASS,
  WORKSPACE_HUB_BTN_SECONDARY_CLASS,
  WORKSPACE_PANEL_CLASS,
} from "@/lib/workspace-ui";

type TemplateRow = {
  id: string;
  name: string;
  description: string | null;
  agreementTypeLabel: string;
  isPlatform: boolean;
};

type TenantOpt = { id: string; name: string; email?: string | null; phone?: string | null };

type PropertyLeaseInfo = {
  id: string;
  unitName: string;
  propertyName: string;
  tenantNames: string[];
};

export function NewAgreementClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tenantFromUrl = searchParams.get("tenantId")?.trim() || "";
  const propertyLeaseFromUrl = searchParams.get("propertyLeaseId")?.trim() || "";
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [tenants, setTenants] = useState<TenantOpt[]>([]);
  const [propertyLease, setPropertyLease] = useState<PropertyLeaseInfo | null>(null);
  const [templateId, setTemplateId] = useState("");
  const [tenantId, setTenantId] = useState(tenantFromUrl);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [disclaimer, setDisclaimer] = useState(AGREEMENT_LEGAL_DISCLAIMER);

  useEffect(() => {
    if (tenantFromUrl) setTenantId(tenantFromUrl);
  }, [tenantFromUrl]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const [tRes, optRes, leaseRes] = await Promise.all([
          fetch("/api/agreements/templates", { cache: "no-store", credentials: "include" }),
          propertyLeaseFromUrl
            ? Promise.resolve(null)
            : fetch("/api/tenants/options", { cache: "no-store", credentials: "include" }),
          propertyLeaseFromUrl
            ? fetch(`/api/properties/leases/${encodeURIComponent(propertyLeaseFromUrl)}`, {
                cache: "no-store",
                credentials: "include",
              })
            : Promise.resolve(null),
        ]);
        const tJson = (await tRes.json()) as {
          templates?: TemplateRow[];
          disclaimer?: string;
          error?: string;
          code?: string;
        };
        if (!tRes.ok) {
          if (!cancelled) setError(tJson.error || "Could not load templates.");
          return;
        }
        if (!cancelled) {
          const list = tJson.templates ?? [];
          setTemplates(list);
          if (tJson.disclaimer) setDisclaimer(tJson.disclaimer);
          const preferred =
            (propertyLeaseFromUrl
              ? list.find((t) => t.name.toLowerCase().includes("property lease"))
              : null) || list[0];
          if (preferred) setTemplateId(preferred.id);
        }
        if (optRes?.ok) {
          const oJson = (await optRes.json()) as {
            mapSuites?: Array<{ tenants?: TenantOpt[] }>;
          };
          const merged = oJson.mapSuites?.flatMap((s) => s.tenants ?? []) ?? [];
          const seen = new Set<string>();
          const unique = merged.filter((t) => {
            if (!t?.id || seen.has(t.id)) return false;
            seen.add(t.id);
            return true;
          });
          if (!cancelled) setTenants(unique.sort((a, b) => a.name.localeCompare(b.name)));
        }
        if (leaseRes) {
          const leaseJson = (await leaseRes.json()) as {
            lease?: {
              id: string;
              unit?: { name?: string };
              property?: { name?: string };
              tenants?: Array<{ name?: string }>;
            };
            error?: string;
          };
          if (!leaseRes.ok || !leaseJson.lease) {
            if (!cancelled) setError(leaseJson.error || "Property lease not found.");
          } else if (!cancelled) {
            setPropertyLease({
              id: leaseJson.lease.id,
              unitName: leaseJson.lease.unit?.name || "Unit",
              propertyName: leaseJson.lease.property?.name || "Property",
              tenantNames: (leaseJson.lease.tenants || [])
                .map((t) => t.name?.trim() || "")
                .filter(Boolean),
            });
          }
        }
      } catch {
        if (!cancelled) setError("Could not load templates.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [propertyLeaseFromUrl]);

  async function create() {
    if (!templateId || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/agreements/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          templateId,
          tenantId: propertyLeaseFromUrl ? null : tenantId || null,
          propertyLeaseId: propertyLeaseFromUrl || null,
          previewMerge: Boolean(propertyLeaseFromUrl),
        }),
      });
      const json = (await res.json()) as { document?: { id: string }; error?: string };
      if (!res.ok || !json.document) throw new Error(json.error || "Could not create draft.");
      router.push(`/agreements/${json.document.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create draft.");
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className={`${WORKSPACE_PANEL_CLASS} flex items-center gap-2 p-6 text-sm text-slate-500`}>
        <Loader2 className="h-4 w-4 animate-spin" /> Loading templates…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-[13px] text-blue-800">
        {disclaimer}
      </p>
      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>
      ) : null}

      <section className={`${WORKSPACE_PANEL_CLASS} space-y-4 p-5`}>
        <label className="block">
          <span className="mb-1 block text-[12px] font-semibold text-slate-600">Template</span>
          <select
            value={templateId}
            onChange={(e) => setTemplateId(e.target.value)}
            className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-[14px]"
          >
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.isPlatform ? "NXRENT · " : "Custom · "}
                {t.name}
              </option>
            ))}
          </select>
          {templates.find((t) => t.id === templateId)?.description ? (
            <p className="mt-1.5 text-[12px] text-slate-500">
              {templates.find((t) => t.id === templateId)?.description}
            </p>
          ) : null}
        </label>

        {propertyLease ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-slate-400">
              Properties lease
            </p>
            <p className="mt-1 font-semibold text-slate-900">
              {propertyLease.propertyName} · {propertyLease.unitName}
            </p>
            <p className="mt-0.5 text-slate-600">
              {propertyLease.tenantNames.length
                ? `Tenant${propertyLease.tenantNames.length > 1 ? "s" : ""}: ${propertyLease.tenantNames.join(", ")}`
                : "No tenants on this lease yet — add them before sending for signature."}
            </p>
          </div>
        ) : (
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-slate-600">
              Assign renter <span className="font-normal text-slate-400">(optional)</span>
            </span>
            <select
              value={tenantId}
              onChange={(e) => setTenantId(e.target.value)}
              className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-[14px]"
            >
              <option value="">No renter yet</option>
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {t.email ? ` · ${t.email}` : ""}
                  {t.phone ? ` · ${t.phone}` : ""}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          <button type="button" disabled={busy || !templateId} className={WORKSPACE_HUB_BTN_PRIMARY_CLASS} onClick={() => void create()}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Create draft
          </button>
          <Link href="/agreements/templates" className={WORKSPACE_HUB_BTN_SECONDARY_CLASS}>
            Manage templates
          </Link>
          <Link href="/agreements" className={WORKSPACE_HUB_BTN_SECONDARY_CLASS}>
            Cancel
          </Link>
        </div>
      </section>
    </div>
  );
}
