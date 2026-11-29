"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Copy, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { AgreementEditor } from "./agreement-editor";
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
  latestVersion: { bodyHtml: string; version: number } | null;
};

export function TemplatesClient() {
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [disclaimer, setDisclaimer] = useState("");
  const [canEditCustom, setCanEditCustom] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editHtml, setEditHtml] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/agreements/templates", { cache: "no-store", credentials: "include" });
      const json = (await res.json()) as {
        templates?: TemplateRow[];
        disclaimer?: string;
        canEditCustom?: boolean;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || "Could not load templates.");
      setTemplates(json.templates ?? []);
      setDisclaimer(json.disclaimer || "");
      setCanEditCustom(Boolean(json.canEditCustom));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load templates.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function duplicate(id: string) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/agreements/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ sourceTemplateId: id }),
      });
      const json = (await res.json()) as { error?: string; template?: TemplateRow };
      if (!res.ok) throw new Error(json.error || "Duplicate failed.");
      await load();
      if (json.template) {
        setEditingId(json.template.id);
        setEditName(json.template.name);
        setEditHtml(json.template.latestVersion?.bodyHtml || "<p></p>");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Duplicate failed.");
    } finally {
      setBusy(false);
    }
  }

  async function createBlank() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/agreements/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: "Custom template",
          agreementType: "CUSTOM",
          bodyHtml: "<p>Describe your agreement terms here.</p>",
        }),
      });
      const json = (await res.json()) as { error?: string; template?: TemplateRow };
      if (!res.ok) throw new Error(json.error || "Create failed.");
      await load();
      if (json.template) {
        setEditingId(json.template.id);
        setEditName(json.template.name);
        setEditHtml(json.template.latestVersion?.bodyHtml || "<p></p>");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Create failed.");
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit() {
    if (!editingId) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/agreements/templates/${encodeURIComponent(editingId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ name: editName, bodyHtml: editHtml }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Save failed.");
      setEditingId(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed.");
    } finally {
      setBusy(false);
    }
  }

  async function archive(id: string) {
    if (!window.confirm("Archive this custom template?")) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/agreements/templates/${encodeURIComponent(id)}`, {
        method: "DELETE",
        credentials: "include",
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Archive failed.");
      if (editingId === id) setEditingId(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Archive failed.");
    } finally {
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

  const customTemplateCount = templates.filter((template) => !template.isPlatform).length;
  const starterTemplateCount = templates.length - customTemplateCount;

  return (
    <div className="space-y-4">
      {disclaimer ? (
        <p className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-[13px] text-blue-800">{disclaimer}</p>
      ) : null}
      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>
      ) : null}

      <section className={`${WORKSPACE_PANEL_CLASS} grid gap-3 p-4 md:grid-cols-[1fr_auto] md:items-center`}>
        <div>
          <p className="text-sm font-semibold text-slate-900">Build once, reuse for every renter</p>
          <p className="mt-1 max-w-2xl text-[13px] text-slate-500">
            Start with an NXRENT example or create your own. Merge fields automatically fill renter, workspace, rent, and date details.
          </p>
        </div>
        <div className="flex gap-2 text-center">
          <div className="rounded-xl bg-slate-50 px-4 py-2">
            <p className="text-lg font-semibold text-slate-900">{customTemplateCount}</p>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Your templates</p>
          </div>
          <div className="rounded-xl bg-blue-50 px-4 py-2">
            <p className="text-lg font-semibold text-blue-900">{starterTemplateCount}</p>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-blue-600">Starters</p>
          </div>
        </div>
      </section>

      <div className="flex flex-wrap gap-2">
        {canEditCustom ? (
          <button type="button" className={WORKSPACE_HUB_BTN_PRIMARY_CLASS} disabled={busy} onClick={() => void createBlank()}>
            <Plus className="h-3.5 w-3.5" />
            New custom template
          </button>
        ) : null}
        <Link href="/agreements/new" className={WORKSPACE_HUB_BTN_SECONDARY_CLASS}>
          Use in new agreement
        </Link>
        <Link href="/agreements" className={WORKSPACE_HUB_BTN_SECONDARY_CLASS}>
          Back
        </Link>
      </div>

      {editingId ? (
        <section className={`${WORKSPACE_PANEL_CLASS} space-y-3 p-4`}>
          <div>
            <p className="text-sm font-semibold text-slate-900">Edit custom template</p>
            <p className="mt-0.5 text-[12px] text-slate-500">
              Use the quick merge fields below to add renter details without typing code.
            </p>
          </div>
          <input
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            className="h-10 w-full rounded-xl border border-slate-200 px-3 text-[14px] font-semibold"
          />
          <AgreementEditor valueHtml={editHtml} onChange={setEditHtml} />
          <div className="flex gap-2">
            <button type="button" className={WORKSPACE_HUB_BTN_PRIMARY_CLASS} disabled={busy} onClick={() => void saveEdit()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Save version
            </button>
            <button type="button" className={WORKSPACE_HUB_BTN_SECONDARY_CLASS} onClick={() => setEditingId(null)}>
              Cancel
            </button>
          </div>
        </section>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2">
        {templates.map((t) => (
          <article key={t.id} className={`${WORKSPACE_PANEL_CLASS} p-4`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400">
                  {t.isPlatform ? "NXRENT starter" : "Your template"} · {t.agreementTypeLabel}
                </p>
                <h3 className="mt-1 text-[15px] font-semibold text-slate-900">{t.name}</h3>
                {t.description ? <p className="mt-1 text-[13px] text-slate-500">{t.description}</p> : null}
                {t.latestVersion ? (
                  <p className="mt-1 text-[11px] text-slate-400">Version {t.latestVersion.version}</p>
                ) : null}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {canEditCustom ? (
                <button
                  type="button"
                  className={WORKSPACE_HUB_BTN_SECONDARY_CLASS}
                  disabled={busy}
                  onClick={() => void duplicate(t.id)}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Duplicate
                </button>
              ) : null}
              {!t.isPlatform ? (
                <>
                  <button
                    type="button"
                    className={WORKSPACE_HUB_BTN_SECONDARY_CLASS}
                    onClick={() => {
                      setEditingId(t.id);
                      setEditName(t.name);
                      setEditHtml(t.latestVersion?.bodyHtml || "<p></p>");
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    className={WORKSPACE_HUB_BTN_SECONDARY_CLASS}
                    disabled={busy}
                    onClick={() => void archive(t.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Archive
                  </button>
                </>
              ) : null}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
